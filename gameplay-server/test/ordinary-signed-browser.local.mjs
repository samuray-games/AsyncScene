// Actual browser requests against the existing native signed Worker on a
// disposable SQLite fixture. Neither the real service nor real accounts are
// used. The browser's actual local session module creates each test key.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import https from 'node:https';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {chromium,webkit} from 'playwright';
import {createGameplayWorker,prepareSignedChatCommitForWorker,prepareSignedChatBattleReadForWorker,prepareNativeChatCatalogForWorker} from '../src/worker.js';
import {createSignedSpectatorVoteHandler} from '../production/signed-spectator-ballot-store.mjs';
import {createOrdinarySpectatorResultDraft,createOrdinarySpectatorNamesDraft,createOrdinarySpectatorDialogueDraft} from '../src/ordinary-progress/ordinary-spectator-result-draft.mjs';
import {playerLine} from '../production/first-battle-existing-lines.mjs';
import {createOrdinaryProfileAdmissionDraft} from '../src/ordinary-progress/ordinary-profile-admission-draft.mjs';
import {createOrdinaryChallengeDraft} from '../src/ordinary-progress/ordinary-challenge-draft.mjs';
import {createOrdinarySignedStartupDraft} from '../src/ordinary-progress/ordinary-signed-startup-draft.mjs';
import {ordinarySignedBattleLoader} from '../src/ordinary-progress/ordinary-signed-move-draft.mjs';
import {createOrdinaryScopedBattlePersistence} from '../src/ordinary-progress/ordinary-scoped-battle-persistence.mjs';
import {registerScopedOrdinaryFixture} from '../src/ordinary-progress/ordinary-joint-draft.local.mjs';
import {readOrdinaryProgressSnapshot} from '../src/ordinary-progress/ordinary-progress-store.mjs';
import {createOrdinaryPublicChatDraft} from '../src/ordinary-progress/ordinary-public-chat-draft.mjs';
import {createOrdinaryPrivateChatDraft} from '../src/ordinary-progress/ordinary-private-chat-draft.mjs';
import {createOrdinaryMessageRevisionDraft} from '../src/ordinary-progress/ordinary-message-revision-draft.mjs';
import {createOrdinaryMessageMoveDraft} from '../src/ordinary-progress/ordinary-message-move-draft.mjs';
import {createOrdinaryEventHistoryDraft,createOrdinaryNpcWitnessHistoryDraft} from '../src/ordinary-progress/ordinary-event-history-draft.mjs';
import {installOrdinaryRepeatViewerEffect,createOrdinaryRepeatViewerEffect} from '../src/ordinary-progress/ordinary-repeat-viewer-effect-draft.mjs';
import {createOrdinaryStagingCompositionDraft} from '../src/ordinary-progress/ordinary-staging-composition-draft.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const lc=globalThis.TacticalCombatLifecycleV1.createLifecycle(globalThis.Game.TacticalCombatV1);
const {config}=JSON.parse(readFileSync(new URL('./ordinary-progress-plan-fictional.json',import.meta.url),'utf8'));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.jpg':'image/jpeg'};
const a='a2000000-0000-4000-8000-000000000001', b='a2000000-0000-4000-8000-000000000002',c='a2000000-0000-4000-8000-000000000003';
const mixed=process.env.ORDINARY_BROWSER_MIXED==='1';
const continuousBrowser=process.env.ORDINARY_BROWSER_CONTINUOUS==='1';
const pairCooldownBrowser=process.env.ORDINARY_BROWSER_PAIR_COOLDOWN==='1';
const noVote=process.env.ORDINARY_BROWSER_NO_VOTE==='1';
const npcPublicHistory=process.env.ORDINARY_BROWSER_NPC_HISTORY==='1';
if(npcPublicHistory)assert.ok(noVote);
if(pairCooldownBrowser)assert.ok(noVote&&!continuousBrowser&&!npcPublicHistory);
if(noVote)assert.ok(!mixed&&process.env.ORDINARY_EXPLICIT_MODE==='1');
const equalRank=process.env.ORDINARY_BROWSER_EQUAL_RANK||'y';
assert.ok(['y','o','r'].includes(equalRank));
const rankZone={y:'pond',o:'yard',r:'district'}[equalRank];
const rankInfluence={y:0,o:6,r:15}[equalRank];
if(equalRank!=='y')assert.ok(process.env.ORDINARY_EXPLICIT_MODE==='1'&&!mixed);

const repeatVoter=process.env.ORDINARY_BROWSER_REPEAT_VOTER==='1';
const publicChatEnabled=process.env.ORDINARY_BROWSER_PUBLIC_CHAT==='1';
const privateChatEnabled=process.env.ORDINARY_BROWSER_PRIVATE_CHAT==='1';
const revisionEnabled=process.env.ORDINARY_BROWSER_REVISION==='1';
const moveEnabled=process.env.ORDINARY_BROWSER_MOVE==='1';
const stickerEnabled=process.env.ORDINARY_BROWSER_STICKER==='1';
const panelLayout=process.env.ORDINARY_BROWSER_NETWORK_PANELS==='1';
const privateNavigationDiagnostic=process.env.ORDINARY_BROWSER_PRIVATE_NAV_DIAGNOSTIC==='1';
const trophyShareEnabled=process.env.ORDINARY_BROWSER_PUBLIC_TROPHY==='1';
if(trophyShareEnabled)assert.ok(panelLayout);
const desktop=process.env.ORDINARY_BROWSER_DESKTOP==='1';
if(desktop)assert.ok(process.env.ORDINARY_EXPLICIT_MODE==='1','desktop ordinary cycle uses the standard entry');
const playerNpcEntry=process.env.ORDINARY_BROWSER_PLAYER_NPC_ENTRY==='1';
const playerNpcIncoming=process.env.ORDINARY_BROWSER_PLAYER_NPC_INCOMING==='1';
const incomingReadyRecovery=process.env.ORDINARY_BROWSER_INCOMING_READY_RECOVERY==='1';
const incomingCatalogRecovery=process.env.ORDINARY_BROWSER_INCOMING_CATALOG_RECOVERY==='1';
assert.ok(!(incomingReadyRecovery&&incomingCatalogRecovery),'independent recovery fixtures');
const entryPricing=process.env.ORDINARY_BROWSER_ENTRY_PRICING==='1';
if(entryPricing)assert.ok(playerNpcEntry);
const playerNpcDirect=process.env.ORDINARY_BROWSER_PLAYER_NPC_DIRECT==='1';
const playerNpcDraw=process.env.ORDINARY_BROWSER_PLAYER_NPC_DRAW==='1';
const playerNpcAuthored=process.env.ORDINARY_BROWSER_PLAYER_NPC_AUTHORED==='1';
const topbarRecovery=process.env.ORDINARY_BROWSER_TOPBAR_RECOVERY==='1';
if(topbarRecovery)assert.ok(process.env.BROWSER_ENGINE!=='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&playerNpcEntry&&playerNpcDirect&&entryPricing&&!playerNpcDraw&&!playerNpcAuthored&&!playerNpcIncoming&&!mixed&&!panelLayout&&!desktop&&!noVote&&!continuousBrowser&&!pairCooldownBrowser&&!repeatVoter&&!publicChatEnabled&&!privateChatEnabled&&equalRank==='y','isolated outgoing Chromium topbar recovery flags');
const legacyCheckpointIsolation=process.env.ORDINARY_BROWSER_LEGACY_CHECKPOINT_ISOLATION==='1';
if(legacyCheckpointIsolation)assert.ok(topbarRecovery,'isolated ordinary result reload uses existing outgoing Chromium fixture');
const pendingVoteReturn=process.env.ORDINARY_BROWSER_PENDING_VOTE_RETURN==='1';
const authoredCommitAckLoss=process.env.ORDINARY_BROWSER_AUTHORED_COMMIT_ACK_LOSS==='1';
const outgoingChallengeAckLoss=process.env.ORDINARY_BROWSER_OUTGOING_CHALLENGE_ACK_LOSS==='1';
if(outgoingChallengeAckLoss)assert.ok(process.env.BROWSER_ENGINE!=='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&playerNpcEntry&&playerNpcDirect&&entryPricing&&playerNpcDraw&&!playerNpcAuthored&&!playerNpcIncoming&&!topbarRecovery&&!legacyCheckpointIsolation&&!pendingVoteReturn&&!authoredCommitAckLoss&&!mixed&&!panelLayout&&!desktop&&!noVote&&!continuousBrowser&&!pairCooldownBrowser&&!repeatVoter&&!publicChatEnabled&&!privateChatEnabled&&equalRank==='y','isolated ordinary outgoing Chromium challenge ACK loss flags');
if(authoredCommitAckLoss)assert.ok(pendingVoteReturn,'authored ACK loss uses isolated pending vote fixture');
if(pendingVoteReturn)assert.ok(process.env.BROWSER_ENGINE!=='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&playerNpcEntry&&playerNpcDirect&&entryPricing&&playerNpcDraw&&playerNpcAuthored&&!playerNpcIncoming&&!topbarRecovery&&!legacyCheckpointIsolation&&!mixed&&!panelLayout&&!desktop&&!noVote&&!continuousBrowser&&!pairCooldownBrowser&&!repeatVoter&&!publicChatEnabled&&!privateChatEnabled&&equalRank==='y','isolated outgoing Chromium authored vote return flags');
const privateNpcReplyEnabled=process.env.ORDINARY_BROWSER_PRIVATE_NPC_REPLY==='1';
const cTraceEnabled=process.env.ORDINARY_BROWSER_PRIVATE_NPC_C_TRACE==='1';
const aTraceEnabled=process.env.ORDINARY_BROWSER_PUBLIC_A_TRACE==='1';
const ownMeTraceEnabled=process.env.ORDINARY_BROWSER_OWN_A_ME_TRACE==='1';
if(ownMeTraceEnabled)assert.ok(!aTraceEnabled&&!cTraceEnabled&&process.env.BROWSER_ENGINE==='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&playerNpcEntry&&playerNpcDirect&&!playerNpcDraw&&!playerNpcAuthored&&!playerNpcIncoming&&!privateNpcReplyEnabled&&!privateNavigationDiagnostic&&!mixed&&!panelLayout&&!desktop&&!noVote&&!continuousBrowser&&!pairCooldownBrowser&&!repeatVoter&&!publicChatEnabled&&!privateChatEnabled&&equalRank==='y','isolated own A me trace flags');
if(aTraceEnabled)assert.ok(!cTraceEnabled&&process.env.BROWSER_ENGINE==='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&publicChatEnabled&&privateChatEnabled&&revisionEnabled&&moveEnabled&&stickerEnabled&&!mixed&&!panelLayout&&!playerNpcEntry&&!privateNpcReplyEnabled&&!privateNavigationDiagnostic&&!desktop&&!noVote&&!continuousBrowser&&!pairCooldownBrowser&&!repeatVoter&&equalRank==='y','isolated public A trace flags');
if(cTraceEnabled)assert.ok(privateNpcReplyEnabled&&process.env.BROWSER_ENGINE==='webkit'&&!privateNavigationDiagnostic);
if(privateNpcReplyEnabled)assert.ok(publicChatEnabled&&privateChatEnabled&&playerNpcDraw&&playerNpcDirect&&playerNpcEntry&&!playerNpcIncoming&&!continuousBrowser&&process.env.ORDINARY_EXPLICIT_MODE==='1');
if(playerNpcAuthored)assert.ok(playerNpcDraw);
if(playerNpcDraw)assert.ok(playerNpcDirect);
if(playerNpcDirect)assert.ok(playerNpcEntry);
if(playerNpcIncoming)assert.ok(playerNpcEntry&&playerNpcDirect&&playerNpcDraw&&playerNpcAuthored);
if(incomingReadyRecovery||incomingCatalogRecovery)assert.ok(process.env.BROWSER_ENGINE!=='webkit'&&process.env.ORDINARY_EXPLICIT_MODE==='1'&&playerNpcIncoming&&entryPricing&&!continuousBrowser&&!mixed&&!panelLayout&&!desktop&&!privateChatEnabled&&!publicChatEnabled&&equalRank==='y','isolated actual incoming ready recovery Chromium fixture');
if(playerNpcEntry)assert.ok(process.env.ORDINARY_EXPLICIT_MODE==='1'&&(!mixed||continuousBrowser)&&!panelLayout&&!noVote);
if(continuousBrowser)assert.ok(mixed&&playerNpcIncoming&&entryPricing&&!repeatVoter&&!privateChatEnabled&&!npcPublicHistory);
if(panelLayout)assert.ok(publicChatEnabled&&privateChatEnabled&&revisionEnabled&&moveEnabled&&stickerEnabled&&mixed&&process.env.ORDINARY_EXPLICIT_MODE==='1');
if(privateNavigationDiagnostic)assert.ok(panelLayout&&!desktop&&!continuousBrowser&&!pairCooldownBrowser&&!noVote&&!playerNpcEntry&&!repeatVoter&&!trophyShareEnabled,'isolated private navigation diagnostic flags');
function open(){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('../migrations/',import.meta.url)).sort())sqlite.exec(readFileSync(new URL('../migrations/'+f,import.meta.url),'utf8'));
 for(const f of ['identity-session-schema.sql','owner-battle-pair-schema.sql','chat-battle-create-effect.sql','chat-battle-commit-effect.sql'])sqlite.exec(readFileSync(new URL('../production/'+f,import.meta.url),'utf8'));
 for(const f of ['ordinary-storage-draft.sql','ordinary-d1-revision-draft.sql','ordinary-battle-scope-proposed.sql','ordinary-named-judge-fixture.sql','ordinary-profile-admission-draft.sql','ordinary-challenge-draft.sql','ordinary-signed-move-draft.sql','ordinary-authored-draw-recognition-draft.sql'])sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8'));
 if(continuousBrowser||pairCooldownBrowser)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-human-pair-cooldown-draft.sql',import.meta.url),'utf8'));
 if(entryPricing)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-entry-pricing-draft.sql',import.meta.url),'utf8'));
 if(playerNpcDirect)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-player-npc-ready-draft.sql',import.meta.url),'utf8'));
 if(playerNpcDraw)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-player-npc-vote-draft.sql',import.meta.url),'utf8'));
 if(mixed)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-viewer-vote-charge-draft.sql',import.meta.url),'utf8'));
 if(publicChatEnabled){
  sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-message-operation-draft.sql',import.meta.url),'utf8'));
  sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-public-chat-draft.sql',import.meta.url),'utf8'));
 }
 if(privateChatEnabled)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-private-chat-draft.sql',import.meta.url),'utf8'));
 if(privateNpcReplyEnabled)for(const f of ['ordinary-private-npc-reply-draft.sql','ordinary-private-npc-pending-draft.sql'])sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/'+f,import.meta.url),'utf8'));
 if(revisionEnabled)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-message-revision-draft.sql',import.meta.url),'utf8'));
 if(moveEnabled)sqlite.exec(readFileSync(new URL('./fixtures/ordinary-progress/ordinary-message-move-draft.sql',import.meta.url),'utf8'));
 const bind=(s,args=[])=>({s,args,bind(...v){return bind(s,v)},run(){const r=sqlite.prepare(s).run(...args);return {success:true,meta:{changes:Number(r.changes)}}},first(){return sqlite.prepare(s).get(...args)??null},all(){return {success:true,results:sqlite.prepare(s).all(...args)}}});
 const db={prepare(s){return bind(s)},async batch(stmts){sqlite.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>/^\s*SELECT\b/i.test(s.s)?s.all():s.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
 return {db,sqlite};
}
function makeTLS(){
 const dir=mkdtempSync(join(tmpdir(),'ordinary-browser-tls-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=localhost','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')],{stdio:'ignore'});
 return {dir,key:readFileSync(join(dir,'key.pem')),cert:readFileSync(join(dir,'cert.pem'))};
}
async function run(browser,tree,tls){
 const {db,sqlite}=open(),contexts=[];
 if(repeatVoter){assert.ok(mixed);await installOrdinaryRepeatViewerEffect(db);}
 let clock=Date.now(),origin,profileOwner,publicChat,privateChat,revisionOwner,moveOwner,worker,env,staging;
 let holdNextOwnRead=null,heldControl=null;
 let privateStickerAckLoss=null,publicStickerAckLoss=null,privateTextAckLoss=null;
 let privateNavigationProbe=null;
 let incomingReadyFaultPending=incomingReadyRecovery;const incomingReadyAttempts=[];
 let incomingCatalogFaultPending=incomingCatalogRecovery;
 if(incomingCatalogRecovery){
  const originalBatch=db.batch.bind(db);
  db.batch=async stmts=>{
   if(incomingCatalogFaultPending&&stmts.some(st=>/^\s*INSERT INTO gameplay_battle_text_catalogs\b/i.test(st.s))){
    assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ordinary_draft_npc_initiative_receipt WHERE kind='created'").get().n,1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_battle_text_catalogs').get().n,0);
    incomingCatalogFaultPending=false; // genuine writer aborts before any catalog row, after the paid receipt
    throw Error('TEXT_CATALOG_TOO_LATE');
   }
   return originalBatch(stmts);
  };
 }
 // Passive observation of NPC-contact outsider C or ordinary public-chat A, opt-in only.
 const traceIndex=(aTraceEnabled||ownMeTraceEnabled)?0:2,traceSession='ordinary-browser-session-'+traceIndex;
 const tracePrefix=ownMeTraceEnabled?'OWN_A_ME':aTraceEnabled?'PUBLIC_A':'PRIVATE_NPC_C';
 const cTrace=(aTraceEnabled||cTraceEnabled||ownMeTraceEnabled)?{page:null,phase:null,server:[],browser:[],epoch:0,t0:performance.now(),overflow:false}:null;
 const cKind=p=>ownMeTraceEnabled?(p==='/v1/me'?'me':null):p==='/v1/ordinary/public-messages'?'public':!aTraceEnabled&&p==='/v1/ordinary/private-messages'?'private':null;
 const cCursor=(u,k)=>{const v=u.searchParams.get(k);return v===null?null:/^[0-9]{1,15}$/.test(v)?v:'invalid';};
 const cKey=u=>({kind:cKind(u.pathname),after:cCursor(u,'after'),revision:cCursor(u,'revisionAfter')});
 const cTime=()=>Math.round((performance.now()-cTrace.t0)*10)/10;
 const cAdd=(list,row)=>{if(list.length>=128){cTrace.overflow=true;return null;}row.id=list.length+1;list.push(row);return row;};
 const cSame=(a,b)=>typeof a.nonce==='string'&&a.nonce.length>0&&a.nonce===b.nonce&&a.kind===b.kind&&a.after!=='invalid'&&a.revision!=='invalid'&&a.after===b.after&&a.revision===b.revision;
 function holdOneOwnRead(){
  let arrived,release;
  const started=new Promise(r=>{arrived=r;}),hold=new Promise(r=>{release=r;});
  holdNextOwnRead={arrived,hold};
  return {started,release:()=>{holdNextOwnRead=null;release();}};
 }
 let holdNextPublicRead=null;
 function holdOnePublicRead(){
  let arrived,release;
  const started=new Promise(r=>{arrived=r;}),hold=new Promise(r=>{release=r;});
  holdNextPublicRead={arrived,hold};
  return {started,release:()=>{holdNextPublicRead=null;release();}};
 }
 const staticRoot=resolve(root,tree);
 const server=https.createServer({key:tls.key,cert:tls.cert},async(req,res)=>{
  try{
   const url=new URL(req.url,origin);
   // Browser-engine control only: no game scripts, signed identities or storage.
   if(url.pathname==='/__fixture/navigation-control')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}).end('<!doctype html><title>Navigation control</title>');
   if(url.pathname==='/__fixture/navigation-control-read'&&heldControl){const pending=heldControl;pending.arrived();await pending.hold;if(!res.destroyed)return res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('ok');return;}
   if(url.pathname.startsWith('/v1/')){
    // Snapshot the probe and stage at HTTP arrival, before any async work.
    // A poll that began in the active document must not become an interrupt
    // solely because its response becomes ready after the stage changes.
    const navProbe=privateNavigationProbe;
    let navRecord=null;
    if(navProbe&&req.method==='GET'&&url.pathname==='/v1/ordinary/private-messages'&&req.headers['session-id']==='ordinary-browser-session-1'){
     const nonce=req.headers['signature-nonce'];
     if(typeof nonce==='string'&&nonce&&typeof req.headers.signature==='string'&&req.headers.signature){
      navRecord={ordinal:navProbe.records.length+1,nonce,stage:navProbe.stage,contains:false,after:url.searchParams.get('after'),arrivedAt:performance.now(),closed:false};
      navProbe.records.push(navRecord);
      res.once('close',()=>{if(privateNavigationProbe===navProbe){navRecord.closed=true;navRecord.closedAt=performance.now();navRecord.finished=res.writableFinished;}});
     }
    }
    let cRead=null;
    if(cTrace?.phase&&req.method==='GET'&&cKind(url.pathname)&&req.headers['session-id']===traceSession){
     const nonce=req.headers['signature-nonce'];
     if(typeof nonce==='string'&&nonce&&typeof req.headers.signature==='string'&&req.headers.signature){
      cRead=cAdd(cTrace.server,{...cKey(url),nonce,arrivalPhase:cTrace.phase(),arrived:cTime()});
      if(cRead)res.once('close',()=>{cRead.closed=cTime();cRead.writableFinished=res.writableFinished;});
     }
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=Buffer.concat(chunks);
    // Hold one actual synthetic sender's public GET across a real reload.
    // The request stays authenticated as before and no browser error is ignored.
    if(holdNextOwnRead&&req.method==='GET'&&url.pathname==='/v1/me'&&req.headers['session-id']==='ordinary-browser-session-0'){
     const pending=holdNextOwnRead;holdNextOwnRead=null;
     if(ownMeTraceEnabled&&cRead){cRead.heldByFixture=true;cRead.heldAt=cTime();}
     pending.arrived();await pending.hold;
     if(ownMeTraceEnabled&&cRead)cRead.releasedAt=cTime();
     if(res.destroyed)return;
    }
    if(holdNextPublicRead&&req.method==='GET'&&url.pathname==='/v1/ordinary/public-messages'&&req.headers['session-id']==='ordinary-browser-session-0'){
     const pending=holdNextPublicRead;holdNextPublicRead=null;pending.arrived();await pending.hold;
     if(res.destroyed)return;
    }
    const request=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body}: {})});
    const response=staging?await staging.fetch(request):url.pathname==='/v1/ordinary-profile'?await profileOwner.enter(request):url.pathname==='/v1/ordinary/public-messages'&&publicChat?await publicChat(request):url.pathname==='/v1/ordinary/private-messages'&&privateChat?await privateChat(request):url.pathname.endsWith('/move-to-dm')&&moveOwner?await moveOwner(request):url.pathname.startsWith('/v1/ordinary/messages/')&&revisionOwner?await revisionOwner(request):await worker.fetch(request,env);
    if((incomingReadyRecovery||incomingCatalogRecovery)&&req.method==='POST'&&url.pathname==='/v1/ordinary/npc-initiative'&&req.headers['session-id']==='ordinary-browser-session-0'){
     const payload=JSON.parse(body.toString('utf8')),nonce=req.headers['signature-nonce'];
     const receipt=sqlite.prepare('SELECT * FROM ordinary_draft_npc_initiative_receipt WHERE actor_id=? AND operation_id=?').get(a,'npc-incoming/'+payload.clientOperationId);
     const snapshot=async()=>({receipt:receipt?{...receipt}:null,battles:sqlite.prepare('SELECT battle_id,version,state_json FROM gameplay_battles ORDER BY battle_id').all(),
      commits:sqlite.prepare('SELECT battle_id,side,ordinary_npc_id FROM gameplay_battle_text_commits ORDER BY battle_id,side').all(),catalogs:sqlite.prepare('SELECT battle_id,catalog_version,sealed FROM gameplay_battle_text_catalogs ORDER BY battle_id').all(),offers:sqlite.prepare('SELECT battle_id,side,channel,offer_id FROM gameplay_battle_text_offers ORDER BY battle_id,side,channel,offer_id').all(),progress:await readOrdinaryProgressSnapshot(db)});
     incomingReadyAttempts.push({payload,nonce,signed:typeof req.headers.signature==='string'&&req.headers.signature.length>0,status:response.status,ack:await response.clone().json(),saved:await snapshot(),
      consumed:sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(req.headers['session-id'],nonce).n});
    }
    // R83: capture the unmodified signed owner result before response delivery.
    // The page-scoped route below loses the genuine ACK, not this TLS socket.
    if(privateStickerAckLoss&&req.method==='POST'&&url.pathname==='/v1/ordinary/private-messages'&&req.headers['session-id']===privateStickerAckLoss.sessionId){
     const op=JSON.parse(body.toString('utf8')),probe=privateStickerAckLoss;
     if(op.type==='message.create'&&op.recipientActorId===probe.recipient&&op.content?.stickerId===probe.stickerId){
      const ack=await response.clone().json(),saved=sqlite.prepare('SELECT message_id,recipient_actor_id,sticker_id,client_operation_id FROM ordinary_draft_private_messages WHERE client_operation_id=? AND author_actor_id=?').get(op.clientOperationId,probe.sender);
      const receipt=sqlite.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(probe.sender,op.clientOperationId);
      const nonce=req.headers['signature-nonce'];
      const consumed=sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(probe.sessionId,nonce).n;
      const envelope={url:url.href,method:req.method,body:body.toString('base64'),session:req.headers['session-id'],nonce,signature:req.headers.signature,timestamp:req.headers['signature-timestamp']};
      probe.attempts.push({body:body.toString('utf8'),nonce,envelope,signed:typeof req.headers.signature==='string'&&req.headers.signature.length>0,status:response.status,ack,saved:saved?{...saved}:null,receipt:receipt?{...receipt}:null,consumed,drop:false});
     }
    }
    // R266: capture the genuine public sticker commit before browser delivery.
    // The page route below loses the ACK, not this TLS request.
    if(publicStickerAckLoss&&req.method==='POST'&&url.pathname==='/v1/ordinary/public-messages'&&req.headers['session-id']===publicStickerAckLoss.sessionId){
     const op=JSON.parse(body.toString('utf8')),probe=publicStickerAckLoss;
     if(op.type==='message.create'&&op.content?.stickerId===probe.stickerId){
      const ack=await response.clone().json(),saved=sqlite.prepare('SELECT message_id,author_actor_id,sticker_id,client_operation_id FROM ordinary_draft_public_messages WHERE client_operation_id=? AND author_actor_id=?').get(op.clientOperationId,probe.sender);
      const receipt=sqlite.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(probe.sender,op.clientOperationId);
      const nonce=req.headers['signature-nonce'];
      const consumed=sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(probe.sessionId,nonce).n;
      const envelope={url:url.href,method:req.method,body:body.toString('base64'),session:req.headers['session-id'],nonce,signature:req.headers.signature,timestamp:req.headers['signature-timestamp']};
      probe.attempts.push({body:body.toString('utf8'),nonce,envelope,signed:typeof req.headers.signature==='string'&&req.headers.signature.length>0,status:response.status,ack,saved:saved?{...saved}:null,receipt:receipt?{...receipt}:null,consumed,drop:false});
     }
    }
    // Separate editable ordinary TEXT operation, native response/receipt/nonce
    // capture before delivery; the prior sticker probe remains unchanged.
    if(privateTextAckLoss&&req.method==='POST'&&url.pathname==='/v1/ordinary/private-messages'&&req.headers['session-id']===privateTextAckLoss.sessionId){
     const op=JSON.parse(body.toString('utf8')),probe=privateTextAckLoss;
     if(op.type==='message.create'&&op.recipientActorId===probe.recipient&&op.content?.text===probe.text){
      const ack=await response.clone().json(),saved=sqlite.prepare('SELECT message_id,recipient_actor_id,text,sticker_id,client_operation_id FROM ordinary_draft_private_messages WHERE client_operation_id=? AND author_actor_id=?').get(op.clientOperationId,probe.sender);
      const receipt=sqlite.prepare('SELECT kind,entity_id FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(probe.sender,op.clientOperationId);
      const nonce=req.headers['signature-nonce'];
      const consumed=sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(probe.sessionId,nonce).n;
      const envelope={url:url.href,method:req.method,body:body.toString('base64'),session:req.headers['session-id'],nonce,signature:req.headers.signature,timestamp:req.headers['signature-timestamp']};
      probe.attempts.push({body:body.toString('utf8'),nonce,envelope,signed:typeof req.headers.signature==='string'&&req.headers.signature.length>0,status:response.status,ack,saved:saved?{...saved}:null,receipt:receipt?{...receipt}:null,consumed,drop:false});
     }
    }
    // Isolated diagnostic only: observe a genuine signed mailbox result before
    // delivery. No request interception, identity override or app instrumentation.
    if(navRecord&&privateNavigationProbe===navProbe){
     const record=navRecord,probe=navProbe;record.status=response.status;
     const payload=response.status===200?await response.clone().json():null;
     if(privateNavigationProbe===probe){
      record.contains=payload?.messages?.some(m=>m.messageId===probe.messageId)===true;
      record.ready=true;record.readyAt=performance.now();
      // Correlate before holding, not just before asserting: a browser request
      // emitted while active may arrive at TLS after the interrupt is armed.
      if(record.stage==='interrupt'&&record.status===200&&!record.closed&&!res.destroyed&&!probe.held&&await probe.matchesInterrupt(record)){
       if(privateNavigationProbe===probe&&probe.stage==='interrupt'&&!probe.held&&!record.closed&&!res.destroyed){probe.held=record;await probe.hold;}
      }
      if(privateNavigationProbe===probe){record.released=true;record.releasedAt=performance.now();}
     }
     if(res.destroyed)return;
    }
    if(cRead){cRead.headersReady=cTime();cRead.status=response.status;}
    res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()));
   }
   const pathname=decodeURIComponent(url.pathname);
   if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();
   const file=resolve(staticRoot,pathname==='/AsyncScene/'?'index.html':pathname.slice('/AsyncScene/'.length));
   if(!file.startsWith(staticRoot+sep))return res.writeHead(404).end();
   try{const bytes=readFileSync(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);}
   catch{return res.writeHead(404).end();}
  }catch(e){console.error('fixture server failure',e.message);res.writeHead(500,{'Content-Type':'application/json'}).end(JSON.stringify({error:'FIXTURE_ERROR'}));}
 });
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
 origin='https://127.0.0.1:'+server.address().port;
 try{
  const box={Game:{__S:{players:{}},Data:{}},setTimeout:()=>0,console};box.window=box;vm.createContext(box);
  vm.runInContext(readFileSync(resolve(staticRoot,'npcs.js'),'utf8'),box);box.Game.NPC.seedPlayers(box.Game.__S);
  const roster=box.Game.NPC.getAll();
  await db.batch([...roster.map(p=>db.prepare('INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,?,?,?,?,?)').bind(p.id,p.role,p.points,p.rep??0,p.wins??0,p.influence)),...['sink','worldBank'].map(id=>db.prepare("INSERT INTO ordinary_draft_progress(actor_id,role,points,rep,wins,influence) VALUES (?,'fixture-pool',0,0,0,0)").bind(id))]);
  const territory={Game:{}};territory.window=territory;vm.runInNewContext(readFileSync(resolve(staticRoot,'ordinary-territory.js'),'utf8'),territory);
  const eligible=new Map([[a,{personId:a,role:'citizen',displayName:'Fictional Alpha'}],[b,{personId:b,role:'citizen',displayName:'Fictional Bravo'}]]);
  if(mixed||privateChatEnabled)eligible.set(c,{personId:c,role:'citizen',displayName:'Fictional Viewer'});
 const args={db,expectedDestinationOrigin:origin,approvedSettings:{maxClockSkewMs:300000,maxBodyBytes:4096},now:()=>clock,resolveOrdinaryAdmission:id=>eligible.get(id),isOrdinaryPairAvailable:(x,y)=>x===a&&y===b,checkPair:territory.Game.OrdinaryTerritory.checkPair};
  const explicit=process.env.ORDINARY_EXPLICIT_MODE==='1';
  env={DB:db,ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',ADMIN_CONTROL_TOKEN:'fixture-only-control-token'.padEnd(40,'_'),COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
  if(explicit){
   env.ORDINARY_STAGING_ONLY='fictional-ordinary-staging';
   staging=createOrdinaryStagingCompositionDraft({env,fixturePeople:[...eligible.values()],now:()=>clock,
    checkPair:args.checkPair,isOrdinaryPairAvailable:args.isOrdinaryPairAvailable,namedJudgeRoster:roster,config,mixed,repeatVoter,
    publicChat:publicChatEnabled,privateChat:privateChatEnabled,revisionChat:revisionEnabled,moveChat:moveEnabled,typedTrophies:trophyShareEnabled,npcPublicHistory,playerNpcDraft:playerNpcEntry,playerNpcReadyDraft:playerNpcDirect,playerNpcVoteDraft:playerNpcDraw,playerNpcIncomingDraft:playerNpcIncoming,humanPairCooldown:continuousBrowser||pairCooldownBrowser,combinedPaidVotes:continuousBrowser,npcPrivateReplies:privateNpcReplyEnabled,pickNpcReady:values=>{if(incomingReadyFaultPending){incomingReadyFaultPending=false;return 'fixture-invalid';}return values.includes('N')?'N':'C';},
    buildGenesis({createdAt,participants}){const r=lc.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null}});
   worker=staging;
  }else{
  const startup=createOrdinarySignedStartupDraft(args);
  if(publicChatEnabled)publicChat=createOrdinaryPublicChatDraft({...args,revisionReads:revisionEnabled,typedTrophies:trophyShareEnabled,includeTypedPlayerNpc:playerNpcDirect});
  if(privateChatEnabled)privateChat=createOrdinaryPrivateChatDraft({...args,revisionReads:revisionEnabled});
  if(revisionEnabled)revisionOwner=createOrdinaryMessageRevisionDraft(args);
  if(moveEnabled)moveOwner=createOrdinaryMessageMoveDraft(args);
  profileOwner=createOrdinaryProfileAdmissionDraft({...args,readOrdinaryStartup:startup.read});
  const challenge=createOrdinaryChallengeDraft({...args,ensureCatalog:prepareNativeChatCatalogForWorker(env,playerLine),
   buildGenesis({createdAt,participants}){const r=lc.createBattle({battleId:crypto.randomUUID(),createdAt,deadlineAt:createdAt+600000,participants});return r.ok?r.state:null}});
  const loader=ordinarySignedBattleLoader(args.resolveOrdinaryAdmission);
  registerScopedOrdinaryFixture(db,createOrdinaryScopedBattlePersistence(db,config),()=>clock,{namedJudgeRoster:roster,paidPersonal:true,paidViewerMixed:mixed});
  worker=createGameplayWorker({voteClosure:{db,now:()=>clock},
   signedChatStart:profileOwner.readOwn,signedChatBattle:challenge,
   signedChatCommit:prepareSignedChatCommitForWorker(env,()=>clock,()=>({quorum:7,durationMs:60000}),null,loader),
   readSignedChatBattle:prepareSignedChatBattleReadForWorker(env,()=>clock,loader),
   signedVote:createSignedSpectatorVoteHandler({...args,requireVoteWindow:true,...(process.env.ORDINARY_EXPLICIT_MODE==='1'?{ordinaryOnly:true,readOrdinaryViewerResult:createOrdinarySpectatorResultDraft(db,{includeVoteId:true}),readOrdinaryViewerNames:createOrdinarySpectatorNamesDraft(db),readOrdinaryViewerDialogue:createOrdinarySpectatorDialogueDraft(db),readOrdinaryEventHistory:createOrdinaryEventHistoryDraft(db),...(repeatVoter?{prepareOrdinaryViewerEffect:createOrdinaryRepeatViewerEffect(db,config)}:{})}:{})})});
  }
  const pages=[];const errors=[];const localSaves=[];const browserPhase=new Map();
  function reportTrace(){
   if(!cTrace)return;
    // Read-only snapshot. Unmatched, ambiguous or capped evidence stays
    // inconclusive. Pageerror events are NEVER attributed by path/time alone.
    const serverFields=r=>({id:r.id,kind:r.kind,arrivalPhase:r.arrivalPhase,arrived:r.arrived,headersReady:r.headersReady??null,status:r.status??null,closed:r.closed??null,writableFinished:r.writableFinished??null,...(ownMeTraceEnabled?{heldByFixture:r.heldByFixture===true,heldAt:r.heldAt??null,releasedAt:r.releasedAt??null}:{})});
    const browserFields=r=>({id:r.id,kind:r.kind,issuedPhase:r.issuedPhase,epoch:r.epoch,issued:r.issued,headers:r.headers??null,status:r.status??null,outcome:r.outcome??null,settled:r.settled??null,settledPhase:r.settledPhase??null,settledEpoch:r.settledEpoch??null});
    const matchedServers=new Set();
    console.log(tree+' '+tracePrefix+'_TRACE_SNAPSHOT '+JSON.stringify({overflow:cTrace.overflow,browserCount:cTrace.browser.length,serverCount:cTrace.server.length,strictErrorCount:errors.length}));
    for(const r of cTrace.browser){
     const matches=cTrace.server.filter(s=>cSame(r,s)),peers=cTrace.browser.filter(b=>cSame(r,b));
     const paired=!cTrace.overflow&&matches.length===1&&peers.length===1?matches[0]:null;
     if(paired)matchedServers.add(paired);
     const correlation=cTrace.overflow?'OVERFLOW_INCONCLUSIVE':paired?'MATCHED':matches.length>1||peers.length>1?'AMBIGUOUS':'UNMATCHED';
     console.log(tree+' '+tracePrefix+'_TRACE '+JSON.stringify({correlation,browser:browserFields(r),server:paired?serverFields(paired):null}));
    }
    for(const r of cTrace.server)if(!matchedServers.has(r))console.log(tree+' '+tracePrefix+'_SERVER_UNMATCHED '+JSON.stringify({correlation:cTrace.overflow?'OVERFLOW_INCONCLUSIVE':'UNMATCHED_SERVER',server:serverFields(r)}));
  }
  const observeJsErrors=(page,trace=false)=>page.addInitScript(trace=>{
   const show=type=>console.debug('FIXTURE_JS_EVENT '+type+(trace?' epoch='+performance.timeOrigin:''));
   window.addEventListener('error',event=>show(event instanceof ErrorEvent?'window-error':'resource-error'));
   window.addEventListener('unhandledrejection',()=>show('unhandled-rejection'));
   if(trace)window.addEventListener('pagehide',()=>show('pagehide'));
  },trace);
  if(process.env.BROWSER_ENGINE==='webkit'&&panelLayout&&!privateNavigationDiagnostic){
   const control=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
   const page=await control.newPage();await observeJsErrors(page);
   page.on('console',msg=>{if(msg.text().startsWith('FIXTURE_JS_EVENT '))console.log(tree+' NAV_CONTROL '+msg.text());});
   page.on('pageerror',error=>console.log(tree+' NAV_CONTROL_PAGE_ERROR '+error.message));
   page.on('requestfailed',r=>{if(new URL(r.url()).pathname==='/__fixture/navigation-control-read')console.log(tree+' NAV_CONTROL_READ_FAILED '+(r.failure()?.errorText||'unknown'));});
   let arrived,release,timer;const started=new Promise(r=>{arrived=r;}),hold=new Promise(r=>{release=r;});heldControl={arrived,hold};
   try{
    await page.goto(origin+'/__fixture/navigation-control',{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>{void fetch('/__fixture/navigation-control-read',{method:'GET',cache:'no-store',credentials:'omit',mode:'cors'}).then(response=>response.text()).catch(()=>{});});
    await Promise.race([started,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native navigation control read not dispatched')),10000);})]);
    await page.reload({waitUntil:'domcontentloaded'});assert.equal(await page.title(),'Navigation control');console.log(tree+' NAV_CONTROL_RELOAD_COMPLETED');
   }finally{clearTimeout(timer);heldControl=null;release();await control.close();}
  }
  async function reloadPhase(page,label){browserPhase.set(page,label+':reload');await page.reload({waitUntil:'domcontentloaded'});browserPhase.set(page,label+':restoring');}
  async function navigatePhase(page,label,click){browserPhase.set(page,label+':navigate');await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}),click()]);browserPhase.set(page,label+':restoring');}

  if(mixed)assert.ok(explicit);
  if(publicChatEnabled)assert.ok(explicit&&(!mixed||panelLayout));
  if(privateChatEnabled)assert.ok(publicChatEnabled);
  if(revisionEnabled)assert.ok(privateChatEnabled);
  if(moveEnabled)assert.ok(revisionEnabled);
  if(stickerEnabled)assert.ok(moveEnabled);
  for(const [i,personId] of (mixed||privateChatEnabled?[a,b,c]:[a,b]).entries()){
   const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:desktop?{width:1440,height:900}:{width:390,height:844},hasTouch:!desktop,serviceWorkers:'block'});
   contexts.push(context);
   // Block every off-origin request without intercepting the legitimate
   // same-origin transport: WebKit navigation manages that request lifetime.
   await context.route(url=>url.origin!==origin,r=>r.abort());
   // Signed fixtures start from an independently named existing local profile.
   // Fresh first-entry/OB scenarios stay in the separate mandatory lesson suite.
   await context.addInitScript(({origin,i})=>{const key='AsyncScene_direct_default_nickname_v1';if(location.origin===origin&&localStorage.getItem(key)===null)localStorage.setItem(key,'Existing_fixture_local_'+i);},{origin,i});
   const page=await context.newPage();browserPhase.set(page,'initial');
   if(cTrace&&i===traceIndex){
    cTrace.page=page;cTrace.phase=()=>browserPhase.get(page);const byRequest=new WeakMap();
    page.on('framenavigated',frame=>{if(frame===page.mainFrame())cTrace.epoch++;});
    page.on('request',r=>{
     const u=new URL(r.url());if(r.method()!=='GET'||u.origin!==origin||!cKind(u.pathname))return;
     const row=cAdd(cTrace.browser,{...cKey(u),nonce:null,issuedPhase:browserPhase.get(page),epoch:cTrace.epoch,issued:cTime()});
     if(!row)return;byRequest.set(r,row);
     void r.allHeaders().then(h=>{if(h['session-id']===traceSession)row.nonce=h['signature-nonce']||null;}).catch(()=>{});
    });
    page.on('response',r=>{const row=byRequest.get(r.request());if(row){row.headers=cTime();row.status=r.status();}});
    for(const event of ['requestfinished','requestfailed'])page.on(event,r=>{
     const row=byRequest.get(r);if(row){row.outcome=event==='requestfailed'?'FAILED':'FINISHED';row.settled=cTime();row.settledPhase=browserPhase.get(page);row.settledEpoch=cTrace.epoch;}
    });
   }
   if(desktop)assert.deepEqual(page.viewportSize(),{width:1440,height:900});
   if(process.env.BROWSER_ENGINE==='webkit'&&(privateChatEnabled||playerNpcEntry)){
    await observeJsErrors(page,!!cTrace&&i===traceIndex);page.on('console',msg=>{if(msg.text().startsWith('FIXTURE_JS_EVENT '))console.log(tree+' '+i+' '+browserPhase.get(page)+' '+msg.text());});
   }
   page.on('pageerror',e=>{errors.push(tree+' '+i+': '+e.message);console.log(tree+' PAGE_ERROR_PHASE '+i+' '+browserPhase.get(page)+' '+e.message);});
   if(process.env.BROWSER_ENGINE==='webkit'&&(privateChatEnabled||playerNpcEntry)){
    const issued=new WeakMap();
    const tracked=r=>{const url=new URL(r.url());return r.method()==='GET'&&url.origin===origin&&(/^\/v1\/(me|battles|players)$/.test(url.pathname)||/^\/v1\/ordinary\/(public|private)-messages$/.test(url.pathname));};
    page.on('request',r=>{if(tracked(r))issued.set(r,{phase:browserPhase.get(page),time:Date.now()});});
    page.on('requestfailed',r=>{if(!tracked(r))return;const url=new URL(r.url()),start=issued.get(r);console.log(tree+' GAME_READ_REQUEST_FAILED '+i+' '+(start?.phase||'unknown')+' -> '+browserPhase.get(page)+' '+url.pathname+' '+(r.failure()?.errorText||'unknown')+' elapsedMs='+(start?Date.now()-start.time:'unknown'));});
   }
   pages.push(page);
   await page.goto(origin+'/AsyncScene/'+(explicit?'?play=local':''),{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>typeof window.Game?.SocialSession?.ensureDeviceKey==='function',{},{timeout:15000});
   const device=await page.evaluate(()=>Game.SocialSession.ensureDeviceKey());
   const sessionId='ordinary-browser-session-'+i,deviceId='ordinary-browser-device-'+i;
   sqlite.prepare('INSERT INTO gameplay_persons VALUES (?,?)').run(personId,clock);
   sqlite.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,1,1,NULL,?)').run(personId,clock);
   sqlite.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,1,?,NULL,?)').run(deviceId,personId,JSON.stringify(device.publicJwk),clock);
   sqlite.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,1,1,1,?,?,NULL)').run(sessionId,personId,deviceId,origin,clock,clock+900000);
   const admitted=await page.evaluate(async ({sessionId,origin,publicChatEnabled,privateChatEnabled,revisionEnabled,moveEnabled,stickerEnabled,panelLayout,trophyShareEnabled,incomingForThisPage})=>{
    await Game.SocialSession.setSession(sessionId,origin);
    const path='/v1/ordinary-profile',bodyText=JSON.stringify({action:'enter'});
    const headers=await Game.SocialSession.signRequest({method:'POST',path,bodyText,sessionId});
    const res=await fetch(path,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:bodyText});
    const result=await res.json();
    localStorage.setItem(Game.SocialConfig.STORAGE_KEY,JSON.stringify({enabled:true,apiOrigin:origin,...(publicChatEnabled?{ordinaryPublicChat:true}:{}) ,...(privateChatEnabled?{ordinaryPrivateChat:true}:{}) ,...(revisionEnabled?{ordinaryRevisionChat:true}:{}) ,...(moveEnabled?{ordinaryMoveChat:true}:{}) ,...(stickerEnabled?{ordinaryStickerChat:true}:{}),...(panelLayout?{ordinaryNetworkPanels:true}:{}),...(incomingForThisPage?{ordinaryNpcInitiative:true}:{}),...(trophyShareEnabled?{ordinaryTrophyChat:true}:{})}));
    return {status:res.status,result};
   },{sessionId,origin,publicChatEnabled,privateChatEnabled,revisionEnabled,moveEnabled,stickerEnabled,panelLayout,trophyShareEnabled,incomingForThisPage:playerNpcIncoming&&!continuousBrowser&&i===0});
   assert.equal(admitted.status,200,JSON.stringify(admitted));assert.equal(admitted.result.actorId,personId);
   assert.equal(admitted.result.ordinaryProgress.progress.points,10);
   if(equalRank!=='y')sqlite.prepare('UPDATE ordinary_draft_progress SET influence=? WHERE actor_id=?').run(rankInfluence,'ordinary-network-'+personId);

   if(explicit){
    await page.waitForFunction(()=>window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true,null,{timeout:15000});
    assert.equal(await page.evaluate(()=>Game.LightOnboardingUI?.active?.()===true),false,'existing local fixture must not run first lesson');
    await page.evaluate(()=>Game.UI.stopLoops());
    const local=await page.evaluate(()=>{
     const name=Game.__S.me.name,key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
     if(Game.OrdinaryWorld.captureConfirmed().kind!=='saved')throw Error('local checkpoint unavailable');
     return {key,name,checkpoint:JSON.parse(localStorage.getItem(key)).checkpoint};
    });
    localSaves.push(local);
    await page.locator('#btnMenu').click();
    const choice=page.getByRole('button',{name:'Сетевой режим',exact:true});
    await choice.waitFor({state:'visible',timeout:10000});
    await navigatePhase(page,'enter-network',()=>choice.click());
    try{await page.locator('#ordinaryNetworkBattleMount #socialBattlesRoot').waitFor({state:(mixed||privateChatEnabled)&&i===2?'attached':'visible',timeout:15000});}
    catch(error){console.error('Explicit mode boundary',await page.evaluate(()=>({config:Game?.SocialConfig?.ordinaryDraftConfig?.()?.enabled===true,modules:!!(Game?.SocialSession&&Game?.SocialApi&&Game?.SocialBattles),blocked:Game?.OrdinaryGameplayEntry?.blocked?.(),target:!!Game?.OrdinaryGameplayEntry?.networkMount?.(),controller:!!Game?.SocialBattles?.controller,boot:window.__uiBootDiagLines||[],title:document.getElementById('ordinaryNetworkTitle')?.textContent})));throw error;}
    const boundary=await page.evaluate(key=>({started:Game.__S?.flags?.started===true||Game.__S?.isStarted===true,capture:Game.OrdinaryWorld.captureStatus(),inert:document.getElementById('app').inert,checkpoint:JSON.parse(localStorage.getItem(key)).checkpoint}),local.key);
    assert.equal(boundary.started,false);assert.equal(boundary.capture,null);assert.equal(boundary.inert,true);assert.deepEqual(boundary.checkpoint.state,local.checkpoint.state);assert.deepEqual(boundary.checkpoint.economy,local.checkpoint.economy);assert.equal(boundary.checkpoint.total,local.checkpoint.total);local.checkpoint=boundary.checkpoint;
   }
  }
  const [A,B,C]=pages;
  if(privateNavigationDiagnostic){
   const tab=(p,id)=>p.locator('button[data-network-tab="'+id+'"]');
   const chat=p=>p.locator('#ordinaryNetworkPublicChat'),dm=p=>p.locator('#ordinaryNetworkPrivateChat');
   const inspect=(p,id)=>dm(p).locator('article[data-message-id="'+id+'"]');
   const publicText='Диагностическая площадь',privateText='Диагностическая личка';
   await chat(B).getByRole('textbox',{name:'Сообщение в общий сетевой чат'}).fill(publicText);
   await chat(B).getByRole('button',{name:'Заслать',exact:true}).click();
   await chat(A).getByText(publicText,{exact:true}).waitFor({state:'visible',timeout:15000});
   await chat(A).getByRole('button',{name:'Личное сообщение: Fictional Bravo',exact:true}).click();
   await dm(A).getByRole('textbox',{name:'Личное сетевое сообщение'}).fill(privateText);
   await dm(A).getByRole('button',{name:'Заслать',exact:true}).click();
   const sent=dm(A).locator('article').filter({hasText:privateText});
   await sent.waitFor({state:'visible',timeout:15000});const messageId=await sent.getAttribute('data-message-id');assert.ok(messageId);
   const saved=()=>sqlite.prepare('SELECT * FROM ordinary_draft_private_messages ORDER BY message_id').all();
   const before=saved();assert.equal(before.length,1);assert.equal(before[0].message_id,messageId);
   const countBefore=await readOrdinaryProgressSnapshot(db);
   const outsider=async()=>{
    const mail=await C.evaluate(async ()=>{
     const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
     const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
     try{return await api.listOrdinaryPrivateMessages(0);}finally{api.dispose();}
    });
    assert.ok(Array.isArray(mail.messages));assert.ok(!mail.messages.some(m=>m.messageId===messageId));
    assert.equal(await C.locator('article[data-message-id="'+messageId+'"]').count(),0);
   };
   await outsider();
   let release;const probe={stage:'active',messageId,records:[],held:null,hold:new Promise(r=>{release=r;})};
   const browserReads=[],browserByRequest=new WeakMap();let documentEpoch=0;
   B.on('framenavigated',frame=>{if(frame===B.mainFrame())documentEpoch++;});
   const tracked=r=>r.method()==='GET'&&new URL(r.url()).origin===origin&&new URL(r.url()).pathname==='/v1/ordinary/private-messages';
   B.on('request',r=>{if(!tracked(r))return;const record={ordinal:browserReads.length+1,documentEpoch,observedAt:performance.now(),stage:probe.stage,phase:browserPhase.get(B),nonce:null,outcome:null};browserReads.push(record);browserByRequest.set(r,record);void r.allHeaders().then(h=>{record.nonce=h['signature-nonce']||null;}).catch(()=>{});});
   B.on('requestfinished',r=>{const record=browserByRequest.get(r);if(record){record.outcome='finished';record.outcomeAt=performance.now();}});
   B.on('requestfailed',r=>{const record=browserByRequest.get(r);if(record){record.outcome='failed';record.outcomeAt=performance.now();}});
   const paired=r=>browserReads.find(x=>x.nonce===r.nonce);
   const bounded=async(fn,label)=>{const until=Date.now()+20000;while(Date.now()<until){const out=fn();if(out)return out;await new Promise(r=>setTimeout(r,25));}throw Error('private navigation diagnostic timeout: '+label);};
   const completed=stage=>probe.records.find(r=>r.stage===stage&&r.ready&&r.status===200&&r.contains&&r.after==='0'&&r.finished&&paired(r)?.stage===stage&&paired(r)?.phase?.startsWith('private-nav-'+stage+':')&&paired(r)?.outcome==='finished');
   const show=async()=>{await tab(B,'dm').waitFor({state:'visible',timeout:15000});if(await tab(B,'dm').getAttribute('aria-pressed')!=='true')await tab(B,'dm').click();await dm(B).getByRole('button',{name:'Fictional Alpha',exact:true}).click();await inspect(B,messageId).getByText(privateText,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await inspect(B,messageId).count(),1);};
   const log=(label,r)=>{
    const observed=paired(r);assert.ok(observed&&r.arrivedAt!==null&&r.readyAt>=r.arrivedAt&&r.releasedAt>=r.readyAt&&r.closedAt>=r.readyAt&&observed.outcomeAt>=observed.observedAt);
    if(observed.outcome==='finished')assert.ok(r.finished&&r.closedAt>=r.releasedAt);
    console.log(tree+' PRIVATE_NAV_DIAGNOSTIC '+label+' serverRequest='+r.ordinal+' browserRequest='+observed.ordinal+' documentEpoch='+observed.documentEpoch+' serverStatus='+r.status+' browserOutcome='+observed.outcome+' phase='+observed.phase+' socketClosedBeforeRelease='+(r.closedAt<r.releasedAt));
   };
   privateNavigationProbe=probe;
   try{
    await B.bringToFront();const oldDocument=await B.evaluate(()=>performance.timeOrigin);await reloadPhase(B,'private-nav-active');const activeDocument=await B.evaluate(()=>performance.timeOrigin);assert.notEqual(activeDocument,oldDocument);await show();
    const active=await bounded(()=>completed('active'),'active native signed message');log('ACTIVE_READ_RENDER',active);
    probe.matchesInterrupt=async record=>{
     const until=performance.now()+5000;
     while(privateNavigationProbe===probe&&probe.stage==='interrupt'&&!probe.held&&!record.closed&&performance.now()<until){
      const observed=paired(record);
      if(observed)return observed.stage==='interrupt'&&observed.documentEpoch===paired(active).documentEpoch&&observed.outcome===null;
      await new Promise(r=>setTimeout(r,25));
     }
     return false;
    };
    probe.stage='interrupt';
    const held=await bounded(()=>probe.held&&paired(probe.held)?probe.held:null,'held authenticated read');assert.equal(held.status,200);assert.equal(paired(held).stage,'interrupt');assert.equal(held.released,undefined);assert.equal(held.closed,false);assert.equal(paired(held).outcome,null);
    await navigatePhase(B,'private-nav-interrupt',()=>B.getByRole('button',{name:'Вернуться в локальную игру'}).click());
    await B.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});await B.evaluate(()=>Game.UI.stopLoops());
    const localDocument=await B.evaluate(()=>performance.timeOrigin);assert.notEqual(localDocument,activeDocument);assert.equal(await B.locator('#ordinaryNetworkBattleMount').count(),0);assert.equal(await B.locator('article[data-message-id="'+messageId+'"]').count(),0);
    release();
    await bounded(()=>held.closed&&held.released&&paired(held)?.outcome,'interrupted request settled');assert.equal(paired(held).documentEpoch,paired(active).documentEpoch);log(paired(held).outcome==='failed'?'REQUEST_FAILED':'NO_CANCELLATION_OBSERVED',held);
    probe.stage='return';
    await B.locator('#btnMenu').click();await navigatePhase(B,'private-nav-return',()=>B.getByRole('button',{name:'Сетевой режим',exact:true}).click());
    assert.notEqual(await B.evaluate(()=>performance.timeOrigin),localDocument);await show();const returned=await bounded(()=>completed('return'),'fresh native signed message');assert.notEqual(returned.nonce,active.nonce);assert.notEqual(returned.nonce,held.nonce);assert.ok(paired(returned).documentEpoch>paired(held).documentEpoch);log('FRESH_READ_RENDER',returned);
    await outsider();assert.deepEqual(saved(),before);assert.deepEqual(await readOrdinaryProgressSnapshot(db),countBefore);
    // A diagnostic observation is not a pass unless all existing strict page
    // errors are absent. The raw cancellation outcome is not classified here.
    assert.deepEqual(errors,[]);console.log(tree+' ORDINARY_PRIVATE_NAV_DIAGNOSTIC_STRICT_PASS');return;
   }finally{privateNavigationProbe=null;release();}
  }
  if(repeatVoter)sqlite.prepare('UPDATE ordinary_draft_progress SET rep=15 WHERE actor_id=?').run('ordinary-network-'+c);
  await reloadPhase(A,'initial-network-A');await reloadPhase(B,'initial-network-B');
  if(playerNpcEntry&&!continuousBrowser){
   // Test-only opt-in: existing signed citizen owns A; the ordinary NPC is
   // native crowd B and has no signer/person/capability. Do not expose this
   // deliberately incomplete creation/read path on any hosted entry.
   let target='npc_weak',targetName='Слабак',challengeAckProof=null;
   if(playerNpcIncoming){
    // Do not touch any challenge or turn controls. The real visible page timer requests native NPC initiative.
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates').get().n,0);
    await A.bringToFront();assert.equal(await A.evaluate(()=>document.hidden),false);
    await A.locator('.sb-card-head').filter({hasText:'Входящий спор'}).waitFor({state:'visible',timeout:70000});
   }else{
    await A.locator('.sb-opponent option[value="'+target+'"]').waitFor({state:'attached',timeout:15000});
    await A.locator('.sb-opponent').selectOption(target);
    if(outgoingChallengeAckLoss){
     // Lose one actual signed create response after the normal handler has
     // created the paid battle. Let the existing browser retry recover it.
     const endpoint=origin+'/v1/battles',attempts=[];
     let routeError=null;
     const snapshot=async()=>({
      battles:sqlite.prepare('SELECT * FROM gameplay_battles ORDER BY battle_id').all(),
      creates:sqlite.prepare('SELECT * FROM ordinary_draft_chat_battle_creates ORDER BY battle_id').all(),
      commits:sqlite.prepare('SELECT * FROM gameplay_battle_text_commits ORDER BY battle_id,side').all(),
      receipts:sqlite.prepare('SELECT * FROM gameplay_command_receipts ORDER BY battle_id,command_id').all(),
      events:sqlite.prepare('SELECT * FROM gameplay_event_outbox ORDER BY battle_id,version,event_id').all(),
      votes:sqlite.prepare('SELECT * FROM gameplay_social_votes ORDER BY vote_id').all(),
      progress:await readOrdinaryProgressSnapshot(db)
     });
     const before=await snapshot();assert.equal(before.creates.length,0);assert.equal(before.battles.length,0);
     const intercept=async route=>{
      try{
       const request=route.request(),headers=await request.allHeaders(),raw=request.postDataBuffer();
       if(request.method()!=='POST'||request.url()!==endpoint||headers['session-id']!=='ordinary-browser-session-0'||!raw){await route.continue();return;}
       const body=raw.toString('utf8'),op=JSON.parse(body),nonce=headers['signature-nonce'];
       assert.ok(nonce&&headers.signature&&headers['signature-timestamp']);
       assert.equal(op.opponentActorId,target);assert.ok(op.clientOperationId);
       assert.ok(attempts.length<2,'unexpected extra create attempt');
       const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
       assert.equal(upstream.url(),endpoint);assert.equal(upstream.status(),attempts.length===0?201:200);
       const ack=await upstream.json(),saved=await snapshot();
       assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(headers['session-id'],nonce).n,1);
       assert.equal(saved.battles.length,1);assert.equal(saved.creates.length,1);assert.equal(saved.votes.length,0);
       assert.equal(saved.battles[0].battle_id,ack.battleId);
       const created=saved.creates[0];assert.equal(created.battle_id,ack.battleId);assert.equal(created.actor_id,a);
       assert.equal(created.operation_id,op.clientOperationId);assert.equal(created.npc_opponent_id,target);assert.equal(created.entry_price_processed,1);
       const fee=saved.progress.snapshot.ledger.filter(r=>r.relatedEvent===ack.battleId&&r.reason==='battle_entry');
       assert.equal(fee.length,1);assert.equal(fee[0].source,'ordinary-network-'+a);assert.equal(fee[0].receiver,'sink');assert.equal(fee[0].amount,1);
       assert.equal(saved.progress.snapshot.players.find(r=>r.actorId==='ordinary-network-'+a).points,9);
       attempts.push({body,nonce,ack,saved});
       if(attempts.length===1){assert.equal(ack.replayed,false);await route.abort('failed');}
       else await route.fulfill({response:upstream});
      }catch(e){routeError=String(e);await route.abort('failed').catch(()=>{});}
     };
     try{
      await A.route(endpoint,intercept);
      await A.getByRole('button',{name:'Вызвать',exact:true}).click();
      await A.locator('.sb-card .sb-commit').waitFor({state:'visible',timeout:15000});
      assert.equal(routeError,null);assert.equal(attempts.length,2);
      const [first,retry]=attempts;assert.equal(first.body,retry.body);assert.notEqual(first.nonce,retry.nonce);
      assert.deepEqual(retry.ack,{...first.ack,replayed:true});assert.deepEqual(retry.saved,first.saved);
      challengeAckProof=first.ack.battleId;
      assert.equal(await A.locator('.sb-card').count(),1);
      assert.equal(await A.locator('.sb-card').getAttribute('data-battle-id'),challengeAckProof);
     }finally{await A.unroute(endpoint,intercept);}
    }else await A.getByRole('button',{name:'Вызвать',exact:true}).click();
   }
   if(incomingReadyRecovery||incomingCatalogRecovery){
    const until=Date.now()+15000;while(incomingReadyAttempts.length<2&&Date.now()<until)await new Promise(r=>setTimeout(r,25));
    assert.equal(incomingReadyAttempts.length,2,'one normal and one recovery-only signed POST');
    const [first,retry]=incomingReadyAttempts;assert.equal(incomingReadyFaultPending,false);assert.equal(incomingCatalogFaultPending,false);
    assert.equal(first.signed,true);assert.equal(retry.signed,true);assert.ok(first.nonce);assert.ok(retry.nonce);assert.notEqual(first.nonce,retry.nonce);assert.equal(first.consumed,1);assert.equal(retry.consumed,1);
    assert.deepEqual(Object.keys(first.payload),['clientOperationId']);assert.deepEqual(retry.payload,incomingCatalogRecovery?{clientOperationId:first.payload.clientOperationId,recoverCatalogOnly:true}:{clientOperationId:first.payload.clientOperationId,recoverOnly:true});
    assert.equal(first.status,503);assert.deepEqual(first.ack,{error:incomingCatalogRecovery?'NPC_CATALOG_PENDING':'NPC_PREPARATION_PENDING'});assert.equal(retry.status,200);
    assert.equal(first.saved.receipt.kind,'created');assert.deepEqual(retry.saved.receipt,first.saved.receipt);
    const battleId=first.saved.receipt.battle_id;assert.deepEqual(retry.ack,{kind:'created',battleId,replayed:true});
    assert.equal(first.saved.battles.length,1);assert.equal(retry.saved.battles.length,1);assert.equal(first.saved.battles[0].battle_id,battleId);assert.equal(retry.saved.battles[0].battle_id,battleId);
    assert.equal(JSON.parse(first.saved.battles[0].state_json).deadlineAt,JSON.parse(retry.saved.battles[0].state_json).deadlineAt);
    assert.deepEqual(first.saved.commits,[]);assert.deepEqual(retry.saved.commits.map(r=>({...r})),[{battle_id:battleId,side:'B',ordinary_npc_id:first.saved.receipt.npc_id}]);
    assert.equal(first.saved.catalogs.length,incomingCatalogRecovery?0:1);
    assert.equal(first.saved.offers.length,incomingCatalogRecovery?0:12);
    assert.deepEqual(retry.saved.catalogs.map(r=>({...r})),[{battle_id:battleId,catalog_version:'ordinary-chat-existing-lines-v1',sealed:1}]);
    assert.equal(retry.saved.offers.length,12);
    assert.deepEqual(retry.saved.progress,first.saved.progress);
    const recovered=A.locator('.sb-card[data-battle-id="'+battleId+'"]');await recovered.locator('.sb-commit').waitFor({state:'visible',timeout:15000});assert.equal(await recovered.count(),1);assert.equal(await A.locator('.sb-card').count(),1);
    const local=await A.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,localSaves[0].key);assert.deepEqual(local,localSaves[0].checkpoint);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE entry_id=?').get(battleId+':entry-debit:fee').n,1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates').get().n,1);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_npc_initiative_receipt').get().n,1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n,0);assert.equal(incomingReadyAttempts.length,2);assert.deepEqual(errors,[]);
    console.log(tree+(incomingCatalogRecovery?' ORDINARY_INCOMING_NPC_CATALOG_RECOVERY_BROWSER_PASS':' ORDINARY_INCOMING_NPC_READY_RECOVERY_BROWSER_PASS'));return;
   }
   const card=A.locator('.sb-card').first();await card.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
   const id=await card.getAttribute('data-battle-id');assert.ok(id);
   if(outgoingChallengeAckLoss)assert.equal(id,challengeAckProof);
   if(playerNpcIncoming){
    const incoming=sqlite.prepare('SELECT npc_incoming,npc_adjacent_outgoing,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').get(id);
    target=incoming.npc_opponent_id;const chosen=roster.find(n=>n.id===target);assert.ok(chosen?.npc&&chosen.role==='crowd'&&chosen.influence<6);targetName=chosen.name;
    assert.deepEqual({...incoming},{npc_incoming:1,npc_adjacent_outgoing:0,npc_opponent_id:target});
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side=\'A\'').get(id).n,0);
    assert.equal(sqlite.prepare('SELECT points FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+a).points,10);
   }
   if(entryPricing){
    const payer=playerNpcIncoming?target:'ordinary-network-'+a;
    const row=sqlite.prepare('SELECT source_id,target_id,amount,reason FROM ordinary_draft_ledger WHERE entry_id=?').get(id+':entry-debit:fee');
    assert.deepEqual({...row},{source_id:payer,target_id:'sink',amount:1,reason:playerNpcIncoming?'battle_entry_npc':'battle_entry'});
    assert.equal(sqlite.prepare('SELECT entry_price_processed FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').get(id).entry_price_processed,1);
    const expected=playerNpcIncoming?10:9;
    assert.equal(sqlite.prepare('SELECT points FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+a).points,expected);
    await A.waitForFunction(want=>document.getElementById('mePoints')?.textContent===String(want),expected,{timeout:15000});
   }
   assert.ok((await card.innerText()).includes(targetName));
   const native=JSON.parse(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json);
   assert.deepEqual(native.participants,{A:{id:a,role:'citizen',ordinaryColor:'y'},B:{id:target,role:'crowd'}});
   assert.deepEqual(sqlite.prepare('SELECT side,person_id FROM gameplay_battle_persons WHERE battle_id=?').all(id).map(r=>({...r})),[{side:'A',person_id:a}]);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_persons WHERE person_id=?').get(target).n,0);
   await reloadPhase(B,'npc-personal-other-occupancy');await B.locator('.sb-opponent').waitFor({state:'visible',timeout:15000});
   assert.equal(await B.locator('.sb-opponent option[value="'+target+'"]').count(),0);
   assert.equal(await B.locator('.sb-card[data-battle-id="'+id+'"]').count(),0);
   if(topbarRecovery){
    // Exercise the actual normal signed A entry, failing only the formatter
    // import during the already-required resume of the same pending battle.
    // The original later held-read / dispose test remains enabled.
    const beforeProgress=await readOrdinaryProgressSnapshot(db);
    const beforeBattle=sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json;
    const localBefore=await A.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,localSaves[0].key);
    assert.deepEqual(localBefore,localSaves[0].checkpoint);
    const formatterURL=u=>u.origin===origin&&u.pathname==='/AsyncScene/ui/ordinary-progress-topbar.local.mjs';
    const signedMe=r=>{const u=new URL(r.url());return u.origin===origin&&u.pathname==='/v1/me'&&r.request().method()==='GET'&&r.status()===200;};
    const formatterFailed=r=>formatterURL(new URL(r.url()))&&r.status()===503;
    const readMe=async response=>{
     const headers=await response.request().allHeaders();assert.equal(headers['session-id'],'ordinary-browser-session-0');assert.ok(headers['signature-nonce']);
     const body=await response.json();assert.equal(body.actorId,a);assert.equal(body.role,'citizen');
     assert.equal(body.ordinaryProgressMode,'server-owned');assert.equal(body.ordinaryProgress.kind,'available');
     const values=body.ordinaryProgress.progress;
     for(const k of ['points','rep','wins','influence'])assert.ok(Number.isSafeInteger(values[k])&&values[k]>=0);
     return Object.fromEntries(['points','rep','wins','influence'].map(k=>[k,values[k]]));
    };
    let formatterFailures=0;
    const failFormatter=route=>{formatterFailures++;return route.fulfill({status:503,headers:{'Cache-Control':'no-store'},contentType:'text/plain',body:'fictional isolated formatter failure'});};
    await A.route(formatterURL,failFormatter,{times:1});
    try{
     const [response]=await Promise.all([A.waitForResponse(signedMe,{timeout:15000}),A.waitForResponse(formatterFailed,{timeout:15000}),reloadPhase(A,'npc-personal-resume-topbar-failure')]);
     const canonical=await readMe(response);
     await A.locator('.sb-card[data-battle-id="'+id+'"] .sb-commit').waitFor({state:'visible',timeout:15000});
     await A.waitForFunction(actor=>Game.SocialBattles.controller?.state?.me?.actorId===actor&&Game.SocialBattles.controller.state.me.ordinaryProgress?.kind==='available'&&Game.OrdinaryProgressTopbar?.source==='social-own-progress-draft',a,{timeout:15000});
     const retry=A.getByRole('button',{name:'Повторить подключение',exact:true});
     await A.getByText('Не удалось показать сетевые показатели. Повтори подключение.',{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.equal(await retry.isVisible(),true);
     const counters=['mePoints','meRep','meWins','meInfluence'];
     assert.deepEqual(await A.evaluate(ids=>ids.map(x=>document.getElementById(x)?.textContent),counters),['—','—','—','—']);
     assert.equal(formatterFailures,1);
     assert.equal(await A.locator('#ordinaryNetworkBattleMount #socialBattlesRoot').count(),1);
     assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeProgress);
     assert.equal(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json,beforeBattle);
     assert.deepEqual(await A.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,localSaves[0].key),localBefore);
     await A.unroute(formatterURL,failFormatter);
     const [restoredResponse]=await Promise.all([A.waitForResponse(signedMe,{timeout:15000}),navigatePhase(A,'npc-personal-topbar-explicit-retry',()=>retry.click())]);
     const restored=await readMe(restoredResponse);assert.deepEqual(restored,canonical);
     const expected=[restored.points,restored.rep,restored.wins,restored.influence].map(String);
     await A.waitForFunction(({ids,values})=>ids.every((x,i)=>document.getElementById(x)?.textContent===values[i]),{ids:counters,values:expected},{timeout:15000});
     await A.locator('.sb-card[data-battle-id="'+id+'"] .sb-commit').waitFor({state:'visible',timeout:15000});
     assert.equal(await A.locator('#ordinaryNetworkBattleMount #socialBattlesRoot').count(),1);
     assert.equal(await retry.isVisible(),false);assert.equal(formatterFailures,1);
     assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeProgress);
     assert.equal(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json,beforeBattle);
     assert.deepEqual(await A.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,localSaves[0].key),localBefore);
     console.log(tree+' ORDINARY_SIGNED_TOPBAR_EXPLICIT_RECOVERY_BROWSER_PASS');
    }finally{await A.unroute(formatterURL,failFormatter);}
   }else{
    await reloadPhase(A,'npc-personal-resume');await A.locator('.sb-card[data-battle-id="'+id+'"] .sb-commit').waitFor({state:'visible',timeout:15000});
   }
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n,0);
   if(playerNpcDirect){
    const ready=sqlite.prepare('SELECT side,ordinary_npc_id,signed_session_id,signed_nonce FROM gameplay_battle_text_commits WHERE battle_id=?').get(id);
    assert.deepEqual({...ready},{side:'B',ordinary_npc_id:target,signed_session_id:null,signed_nonce:null});
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_battle_capabilities WHERE battle_id=?').get(id).n,0);
    const active=A.locator('.sb-card[data-battle-id="'+id+'"]');
    await active.getByLabel('Тип атаки',{exact:true}).selectOption('N');
    await active.getByLabel('Тип защиты',{exact:true}).selectOption(playerNpcDraw&&!playerNpcAuthored?'C':'S');
    const authoredLine='Я готов обсудить факты и ответить за свои слова.';
    if(playerNpcAuthored){
     const plate=active.getByRole('textbox',{name:'Реплика, нажми чтобы изменить'}).first();
     await plate.click();await plate.fill(authoredLine);await plate.press('Enter');
    }
    browserPhase.set(A,'npc-personal-commit');
    const heldOwn=!playerNpcDraw?holdOneOwnRead():null;
    clock=Math.max(clock+1000,Date.now()+1000);
    let ackLossProof=null;
    if(authoredCommitAckLoss){
     // Lose exactly one genuine successful signed commit response, after
     // the fixture handler has persisted the move. The UI must retry itself.
     const endpoint=origin+'/v1/battles/'+id+'/commit',attempts=[];
     const snapshot=async()=>({
      battle:sqlite.prepare('SELECT * FROM gameplay_battles WHERE battle_id=?').get(id),
      commits:sqlite.prepare('SELECT * FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').all(id),
      receipts:sqlite.prepare('SELECT * FROM gameplay_command_receipts WHERE battle_id=? ORDER BY command_id').all(id),
      events:sqlite.prepare('SELECT * FROM gameplay_event_outbox WHERE battle_id=? ORDER BY version,event_id').all(id),
      votes:sqlite.prepare('SELECT * FROM gameplay_social_votes WHERE battle_id=? ORDER BY vote_id').all(id),
      results:sqlite.prepare('SELECT * FROM ordinary_draft_result WHERE battle_id=?').all(id),
      progress:await readOrdinaryProgressSnapshot(db)
     });
     const before=await snapshot();let routeError=null;
     assert.equal(before.commits.filter(r=>r.side==='A').length,0);
     const intercept=async route=>{
      try{
       const request=route.request(),headers=await request.allHeaders(),raw=request.postDataBuffer();
       if(request.method()!=='POST'||request.url()!==endpoint||headers['session-id']!=='ordinary-browser-session-0'||!raw){await route.continue();return;}
       assert.ok(headers['signature-nonce']&&headers.signature&&headers['signature-timestamp']);
       const body=raw.toString('utf8'),op=JSON.parse(body),nonce=headers['signature-nonce'];
       assert.ok(op.commandId&&Object.values(op.textIntent).some(x=>x.finalText===authoredLine));
       assert.ok(attempts.length<2,'unexpected extra commit attempt');
       const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
       assert.equal(upstream.url(),endpoint);assert.equal(upstream.status(),200);
       const ack=await upstream.json(),saved=await snapshot();
       // A new commit consumes its signed nonce; the existing verified
       // receipt-return branch is read-only and returns before applySignedRequest.
       // Replays must not create a second mutation or a consumed-nonce row.
       const consumed=sqlite.prepare('SELECT COUNT(*) n FROM gameplay_identity_consumed_nonces WHERE session_id=? AND nonce=?').get(headers['session-id'],nonce).n;
       assert.equal(ack.replayed,attempts.length===1,'native commit receipt replay flag');
       assert.equal(consumed,attempts.length===0?1:0,'native commit vs read-only receipt replay nonce');
       const own=saved.commits.filter(r=>r.side==='A');assert.equal(own.length,1);
       assert.equal(own[0].signed_session_id,headers['session-id']);
       assert.ok([own[0].attack_text,own[0].defense_text].includes(authoredLine));
       assert.equal(saved.votes.length,1);assert.equal(saved.results.length,0);
       assert.ok(ack.view?.selfCommitted&&ack.view?.revealed);
       attempts.push({body,nonce,ack,saved});
       if(attempts.length===1){assert.equal(ack.replayed,false);assert.equal(own[0].signed_nonce,nonce);await route.abort('failed');}
       else await route.fulfill({response:upstream});
      }catch(e){routeError=e?.stack||String(e);await route.abort('failed').catch(()=>{});}
     };
     try{
      await A.route(endpoint,intercept);
      await active.getByRole('button',{name:'Готово',exact:true}).click();
      await A.waitForFunction(id=>{const state=Game.SocialBattles.controller.state;return state.views.get(id)?.revealed===true&&!state.busy.has(id);},id,{timeout:15000});
      assert.equal(routeError,null);assert.equal(attempts.length,2);
      const [first,retry]=attempts;assert.equal(first.body,retry.body);assert.notEqual(first.nonce,retry.nonce);
      assert.equal(retry.ack.replayed,true);assert.deepEqual(retry.saved,first.saved);
      for(const field of ['code','eventIds','version'])assert.deepEqual(retry.ack[field],first.ack[field]);
      assert.equal(first.saved.commits.filter(r=>r.side==='A').length,1);
      // The own commit and its normal system reveal each persist a receipt.
      // Verify the exact two new command IDs, not a global +1 assumption.
      const ownCommandId='A:'+JSON.parse(first.body).commandId, revealCommandId='system:reveal:'+id;
      const priorIds=new Set(before.receipts.map(row=>row.command_id));
      assert.ok(!priorIds.has(ownCommandId)&&!priorIds.has(revealCommandId));
      const unchanged=first.saved.receipts.filter(row=>priorIds.has(row.command_id));
      assert.deepEqual(unchanged,before.receipts);
      const added=first.saved.receipts.filter(row=>!priorIds.has(row.command_id));
      assert.deepEqual(added.map(row=>row.command_id).sort(),[ownCommandId,revealCommandId].sort());
      const ownReceipt=added.find(row=>row.command_id===ownCommandId);
      assert.equal(ownReceipt.code,first.ack.code);assert.equal(ownReceipt.recorded_version,first.ack.version);
      assert.deepEqual(JSON.parse(ownReceipt.event_ids_json),first.ack.eventIds);
      assert.equal(first.saved.progress.snapshot.ledger.filter(r=>r.relatedEvent===id&&r.reason==='battle_entry').length,1);
      assert.equal(await active.locator('.sb-commit').count(),0);
      assert.equal(await active.locator('.sb-dialogue textarea,.sb-dialogue input,.sb-dialogue [contenteditable="true"]').count(),0);
      ackLossProof=first.saved.votes[0].vote_id;
     }finally{await A.unroute(endpoint,intercept);}
    }else{
     await active.getByRole('button',{name:'Готово',exact:true}).click();
     await A.waitForFunction(id=>Game.SocialBattles.controller.state.views.get(id)?.revealed===true,id,{timeout:15000});
    }
    const closed=JSON.parse(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json);
    let recognized='A_WIN',pendingReturnVote=null;
    if(playerNpcDraw){
     assert.equal(closed.phase,'revealed');assert.equal(closed.socialVoteTrigger,playerNpcAuthored?'AUTHORED_TEXT':'DRAW');
     const vote=sqlite.prepare('SELECT v.vote_id,d.deadline_at_ms,d.quorum FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').get(id);
     assert.equal(vote.quorum,7);
     if(pendingVoteReturn){
      // The existing signed reply is already accepted; keep fixture time
      // before the deadline while the same ordinary profile reloads.
      const stored=()=>({
       battle:sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json,
       create:sqlite.prepare('SELECT * FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').get(id),
       commits:sqlite.prepare('SELECT * FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').all(id),
       votes:sqlite.prepare('SELECT * FROM gameplay_social_votes WHERE battle_id=? ORDER BY vote_id').all(id),
       deadline:sqlite.prepare('SELECT * FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(vote.vote_id),
       ballots:sqlite.prepare('SELECT * FROM gameplay_social_npc_ballots WHERE vote_id=? ORDER BY ordinary_npc_id').all(vote.vote_id),
       results:sqlite.prepare('SELECT * FROM ordinary_draft_result WHERE battle_id=?').all(id)
      });
      const before=stored(),progressBefore=await readOrdinaryProgressSnapshot(db);
      assert.equal(before.deadline.status,'open');assert.ok(clock<vote.deadline_at_ms);
      assert.equal(before.votes.length,1);assert.equal(before.votes[0].vote_id,vote.vote_id);
      assert.equal(before.commits.length,2);assert.equal(before.commits.filter(row=>row.side==='A'&&row.signed_session_id).length,1);
      assert.equal(before.results.length,0);
      const oldDocument=await A.evaluate(()=>performance.timeOrigin);
      await reloadPhase(A,'npc-personal-open-vote-return');
      assert.notEqual(await A.evaluate(()=>performance.timeOrigin),oldDocument);
      const pending=A.locator('.sb-card[data-battle-id="'+id+'"]');
      await pending.waitFor({state:'visible',timeout:15000});
      if(!await pending.locator('.sb-body').count())await pending.locator('.sb-card-head').click();
      const waiting=pending.locator('.sb-social');
      await waiting.waitFor({state:'visible',timeout:15000});
      assert.equal(await waiting.textContent(),'Толпа решает. Признанный итог появится после голосования.');
      await A.waitForFunction(({actor,battleId})=>{const c=Game.SocialBattles?.controller,v=c?.state?.views?.get(battleId);return c?.state?.me?.actorId===actor&&v?.selfCommitted===true&&v?.revealed===true&&v?.socialOutcome==='PENDING'&&v?.recognizedOutcome==='PENDING';},{actor:a,battleId:id},{timeout:15000});
      assert.match(await pending.locator('.sb-card-head').innerText(),/Голосование/);
      assert.match(await pending.locator('.sb-dialogue').innerText(),new RegExp(authoredLine));
      assert.equal(await pending.locator('.sb-commit').count(),0);
      assert.equal(await pending.locator('.sb-dialogue textarea,.sb-dialogue input,.sb-dialogue [contenteditable="true"]').count(),0);
      assert.equal(await pending.locator('.sb-recognized-outcome').count(),0);
      assert.equal(await pending.count(),1);
      assert.equal(await A.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]').count(),0);
      assert.ok(clock<vote.deadline_at_ms);assert.deepEqual(stored(),before);
      assert.deepEqual(await readOrdinaryProgressSnapshot(db),progressBefore);
      pendingReturnVote=vote.vote_id;
     }
     clock=vote.deadline_at_ms+1;await worker.scheduled({});
     const result=sqlite.prepare('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(vote.vote_id);
     assert.equal(result.status,'closed');assert.equal(result.count_a+result.count_b,7);assert.equal(result.npc_count,7);assert.equal(result.human_count,0);
     const votes=sqlite.prepare('SELECT ordinary_npc_id FROM gameplay_social_npc_ballots WHERE vote_id=?').all(vote.vote_id);
     assert.equal(new Set(votes.map(x=>x.ordinary_npc_id)).size,7);assert.ok(votes.every(x=>x.ordinary_npc_id!==target));
     recognized=result.final_choice+'_WIN';
    }else{
     assert.equal(closed.phase,'final');assert.equal(closed.recognizedOutcome,'A_WIN');
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=? AND recognized_outcome=?').get(id,recognized).n,1);
    let legacyIsolationBefore=null;
    if(legacyCheckpointIsolation){
     // Exact historical Stage7.15 reload fixture shape, locally seeded
     // against the already completed fictional server-owned result.
     const key='AsyncScene_stage715_gameplay_v1';
     const legacy=JSON.stringify({version:1,state:{
      flags:{stage715Demo:true,stage715DemoPhase:'battle_unlocked',started:true},isStarted:true,
      me:{id:'me',name:'Fictional Legacy',points:0,wins:0},rep:1,
      players:{npc_stage7_ken:{id:'npc_stage7_ken',name:'Райхан',npc:true,role:'crowd',points:10}},
      battles:[{id:'stage7_15_first_battle',status:'pickDefense',resolved:false,finished:false,
       opponentId:'npc_stage7_ken',meta:{stage715BattleId:'stage7_15_first_battle',stage715RayhanScripted:true},
       attack:{text:'Извините, кто тут дерзкий?? Выберите ответ быстренько!',group:'who'},
       _defenseChoices:[{id:'canon_who',group:'who',stage715DisplayText:'Похоже, ты…'}]}],
      events:[],chat:[{name:'Райхан',text:'всем привет в этом чатике!'}]
     }});
     const present=await A.evaluate(({key,legacy})=>{
      localStorage.setItem(key,legacy);
      return Game.Stage715Demo?.hasPersistedCheckpoint()===true&&localStorage.getItem(key)===legacy;
     },{key,legacy});
     assert.equal(present,true,'valid old tutorial checkpoint is present before result reload');
     legacyIsolationBefore={key,legacy,progress:await readOrdinaryProgressSnapshot(db),
      result:{...sqlite.prepare('SELECT * FROM ordinary_draft_result WHERE battle_id=?').get(id)},
      battle:sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json,
      local:await A.evaluate(key=>localStorage.getItem(key),localSaves[0].key)};
     assert.ok(legacyIsolationBefore.local,'ordinary local checkpoint raw envelope present');
    }
    if(heldOwn){
     let timeout;
     try{
      await Promise.race([heldOwn.started,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('ordinary personal result refresh was not observed')),10000);})]);
      browserPhase.set(A,'npc-personal-reload-with-read');
      await A.reload({waitUntil:'domcontentloaded'});
     }finally{clearTimeout(timeout);heldOwn.release();}
    }else {browserPhase.set(A,'npc-personal-result-reload');await A.reload({waitUntil:'domcontentloaded'});}
    browserPhase.set(A,'npc-personal-restored');
    const finished=A.locator('.sb-card[data-battle-id="'+id+'"]');await finished.waitFor({state:'visible',timeout:15000});
    if(!await finished.locator('.sb-body').count())await finished.locator('.sb-card-head').click();
    await finished.locator('.sb-recognized-outcome').waitFor({state:'visible',timeout:15000});
    assert.ok((await finished.locator('.sb-recognized-outcome').innerText()).includes(recognized==='A_WIN'?'Fictional Alpha':targetName));
    assert.equal(await finished.locator('.sb-dialogue .sb-plate').count(),4);
    if(playerNpcAuthored)assert.match(await finished.locator('.sb-dialogue').innerText(),new RegExp(authoredLine));
    // Exact V4 text, derived only from this actual native result.
    const copyMech=closed.mechanicalOutcome;assert.ok(['A_WIN','B_WIN','DRAW'].includes(copyMech));
    const copyName=side=>side==='A'?'Fictional Alpha':targetName;
    const expectedCopy=[copyMech==='DRAW'?'Бой закончился вничью.':'Победитель боя: '+copyName(copyMech[0])+'.'];
    let copyCase=copyMech==='DRAW'?'DRAW':'MECHANICAL_ONLY';
    if(!playerNpcDraw){
     assert.equal(closed.socialVoteTrigger,'NONE');assert.equal(closed.socialOutcome,'NONE');assert.equal(closed.recognizedOutcome,copyMech);
     expectedCopy.push('Итог боя стал официальным итогом.');copyCase='DIRECT';
    }else if(playerNpcAuthored&&copyMech!=='DRAW'){
     const copySaved=sqlite.prepare('SELECT social_outcome,recognized_outcome FROM gameplay_closed_draw_recognition WHERE battle_id=?').get(id);
     assert.ok(copySaved);assert.equal(copySaved.recognized_outcome,recognized);assert.ok(['A_SUPPORT','B_SUPPORT'].includes(copySaved.social_outcome));
     const side=copySaved.social_outcome[0];assert.equal(copySaved.recognized_outcome,side+'_WIN');
     if(side===copyMech[0]){expectedCopy.push('Зрители поддержали победителя боя.');copyCase='ALIGNED';}
     else{expectedCopy.push('Зрители поддержали '+copyName(side)+'. Официальная победа за ним.');copyCase='FLIP';}
    }else if(!playerNpcAuthored){assert.equal(copyMech,'DRAW');}
    const copyLines=finished.locator('.sb-approved-copy');assert.deepEqual(await copyLines.allTextContents(),expectedCopy);
    for(const node of await copyLines.all())assert.equal(await node.isVisible(),true);
    console.log(tree+' ORDINARY_APPROVED_RESULT_COPY_BROWSER_PASS '+copyCase);

    const progress=sqlite.prepare('SELECT points,rep FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+a);
    if(!playerNpcDraw)assert.deepEqual({...progress},{points:entryPricing&&!playerNpcIncoming?11:12,rep:1});
    await A.waitForFunction(want=>document.getElementById('mePoints')?.textContent===String(want.points)&&document.getElementById('meRep')?.textContent===String(want.rep),progress,{timeout:15000});
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').get(id).n,1);
    if(panelLayout)await A.locator('button[data-network-tab="events"]').click();
    const historyRow=A.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]');
    await historyRow.waitFor({state:'visible',timeout:15000});assert.equal(await historyRow.count(),1);
    assert.ok((await historyRow.innerText()).includes('Fictional Alpha и '+targetName));
    if(pendingReturnVote){
     assert.equal(sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id,pendingReturnVote);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?').get(id).n,1);
     assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='A'").get(id).n,1);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?').get(pendingReturnVote).n,7);
     console.log(tree+' ORDINARY_PLAYER_NPC_PENDING_VOTE_RETURN_BROWSER_PASS');
     if(authoredCommitAckLoss){
      assert.equal(ackLossProof,pendingReturnVote);
      assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND reason='battle_entry'").get(id).n,1);
      console.log(tree+' ORDINARY_PLAYER_NPC_AUTHORED_COMMIT_ACK_LOSS_BROWSER_PASS');
     }
    }
    if(legacyIsolationBefore){
     const {key,legacy,progress:before,result,battle,local}=legacyIsolationBefore;
     const want=sqlite.prepare('SELECT points,rep,wins,influence FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+a);
     await A.waitForFunction(({actor,values})=>Game.SocialBattles.controller?.state?.me?.actorId===actor&&
      ['mePoints','meRep','meWins','meInfluence'].every((k,i)=>document.getElementById(k)?.textContent===String(values[i])),
      {actor:a,values:[want.points,want.rep,want.wins,want.influence]},{timeout:15000});
     assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
     assert.deepEqual({...sqlite.prepare('SELECT * FROM ordinary_draft_result WHERE battle_id=?').get(id)},result);
     assert.equal(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json,battle);
     assert.deepEqual(await A.evaluate(({key,localKey})=>({legacy:localStorage.getItem(key),
      local:localStorage.getItem(localKey),legacyResumed:Game.__S?.flags?.stage715Demo===true,
      legacyPresent:Game.Stage715Demo?.hasPersistedCheckpoint()===true,legacyActive:Game.Stage715Demo?.isActive()===true,
      ordinaryMounted:!!document.querySelector('#ordinaryNetworkBattleMount #socialBattlesRoot'),inert:document.getElementById('app').inert}),
      {key,localKey:localSaves[0].key}),{legacy,local,legacyResumed:false,legacyPresent:true,legacyActive:false,ordinaryMounted:true,inert:true});
     assert.equal(await A.locator('.sb-card[data-battle-id="'+id+'"]').count(),1);
     console.log(tree+' ORDINARY_LEGACY_STAGE715_CHECKPOINT_ISOLATION_BROWSER_PASS');
    }
    await reloadPhase(B,'npc-personal-other-history');
    const otherHistory=await B.evaluate(async ()=>{
     const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
     const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
     try{return (await api.listPublicBattles()).ordinaryHistory;}finally{api.dispose();}
    });assert.deepEqual(otherHistory,[]);
    if(privateNpcReplyEnabled){
     // Test-only deterministic captured samples; actual pending trigger,
     // signed ordinary post and private mailbox route remain unchanged.
     const fact=sqlite.prepare('SELECT closed_at_ms FROM gameplay_social_vote_deadlines WHERE status=\'closed\' AND vote_id=(SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?)').get(id);
     assert.ok(fact);clock=Math.max(clock,fact.closed_at_ms)+1;
     const before=await readOrdinaryProgressSnapshot(db);
     const samples=[0,0];sqlite.function('random',()=>samples.shift()??0);
     const text='Поговорим после спора.',publicPanel=A.locator('#ordinaryNetworkPublicChat');
     const field=publicPanel.getByRole('textbox',{name:'Сообщение в общий сетевой чат'});
     await field.waitFor({state:'visible',timeout:15000});await field.fill(text);
     await publicPanel.getByRole('button',{name:'Заслать',exact:true}).click();
     await publicPanel.getByText(text,{exact:true}).waitFor({state:'visible',timeout:15000});
     const captured=sqlite.prepare('SELECT p.source_message_id,p.choice_sample,p.phrase_sample,p.roster_snapshot_json FROM ordinary_draft_private_npc_pending p JOIN ordinary_draft_public_messages m ON m.message_id=p.source_message_id WHERE m.text=?').get(text);
     assert.ok(captured);assert.equal(captured.choice_sample,0);assert.equal(captured.phrase_sample,0);
     const influence=JSON.parse(captured.roster_snapshot_json)[target];
     const prefix=influence>=12?'ответ':influence>=8?'ход':influence>=4?'спор':'раунд';
     const expected=prefix+': '+{A_WIN:'народ притих',B_WIN:'зал поднялся',DRAW:'народ ждет'}[recognized];
     const privatePanel=A.locator('#ordinaryNetworkPrivateChat');
     const contact=privatePanel.getByRole('button',{name:targetName+' · NPC',exact:true});
     await contact.waitFor({state:'visible',timeout:15000});await contact.click();
     await privatePanel.getByText(expected,{exact:true}).waitFor({state:'visible',timeout:15000});
     const row=sqlite.prepare('SELECT reply_id,reply_text,npc_id FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').get(captured.source_message_id);
     assert.equal(row.reply_text,expected);assert.equal(row.npc_id,target);
     assert.equal(await privatePanel.locator('[data-npc-reaction-id="'+row.reply_id+'"]').count(),1);
     assert.equal(await privatePanel.locator('form').isVisible(),false);
     assert.equal(await publicPanel.getByText(expected,{exact:true}).count(),0);
     for(const outsider of [B,C]){
      const panel=outsider.locator('#ordinaryNetworkPrivateChat');
      await panel.waitFor({state:'visible',timeout:15000});
      const own=await outsider.evaluate(async ()=>{
       const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
       const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
       try{return await api.listOrdinaryPrivateMessages(0);}finally{api.dispose();}
      });
      assert.equal(Object.hasOwn(own,'npcReplies'),false);
      assert.equal(await panel.getByRole('button',{name:targetName+' · NPC',exact:true}).count(),0);
     }
     // One ordinary absence/return on the same browser profile: unload the
     // game page (no polling while away), then reopen its original URL.
     // No fixture-clock advance or additional gameplay actions.
     const returnUrl=A.url();
     browserPhase.set(A,'npc-private-native-away');
     await A.goto('about:blank',{waitUntil:'domcontentloaded'});
     assert.equal(A.url(),'about:blank');
     browserPhase.set(A,'npc-private-native-return');
     await A.goto(returnUrl,{waitUntil:'domcontentloaded'});
     browserPhase.set(A,'npc-private-native-restored');
     await A.locator('#mePoints').waitFor({state:'visible',timeout:15000});
     await A.locator('#meRep').waitFor({state:'visible',timeout:15000});
     await A.waitForFunction(want=>document.getElementById('mePoints')?.textContent===String(want.points)&&document.getElementById('meRep')?.textContent===String(want.rep),progress,{timeout:15000});
     await finished.waitFor({state:'visible',timeout:15000});
     if(!await finished.locator('.sb-body').count())await finished.locator('.sb-card-head').click();
     await finished.locator('.sb-recognized-outcome').waitFor({state:'visible',timeout:15000});
     assert.ok((await finished.locator('.sb-recognized-outcome').innerText()).includes(recognized==='A_WIN'?'Fictional Alpha':targetName));
     assert.equal(await finished.locator('.sb-dialogue .sb-plate').count(),4);
     if(playerNpcAuthored)assert.match(await finished.locator('.sb-dialogue').innerText(),new RegExp(authoredLine));
     await historyRow.waitFor({state:'visible',timeout:15000});
     assert.equal(await historyRow.count(),1);
     assert.ok((await historyRow.innerText()).includes('Fictional Alpha и '+targetName));
     await contact.waitFor({state:'visible',timeout:15000});await contact.click();
     await privatePanel.getByText(expected,{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.equal(await privatePanel.locator('[data-npc-reaction-id="'+row.reply_id+'"]').count(),1);
     assert.equal(await publicPanel.getByText(expected,{exact:true}).count(),0);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_npc_reply WHERE source_message_id=?').get(captured.source_message_id).n,1);
     assert.deepEqual(await readOrdinaryProgressSnapshot(db),before);
     console.log(tree+' ORDINARY_PRIVATE_NPC_NATIVE_CONTACT_BROWSER_PASS');
     console.log(tree+' ORDINARY_RETURN_BATTLE_AND_NPC_MAILBOX_BROWSER_PASS');
     if(desktop){
      assert.deepEqual(A.viewportSize(),{width:1440,height:900});
      await A.waitForFunction(actor=>Game.SocialBattles.controller?.state?.me?.actorId===actor,a,{timeout:15000});
      const returnedSession=await A.evaluate(async ()=>{const cfg=Game.SocialConfig.ordinaryDraftConfig();return (await Game.SocialSession.getSession(cfg.apiOrigin)).sessionId;});
      assert.equal(returnedSession,'ordinary-browser-session-0');
      await publicPanel.getByText(text,{exact:true}).waitFor({state:'visible',timeout:15000});
      assert.equal(await publicPanel.getByText(text,{exact:true}).count(),1);
      const returnedVote=sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id);
      assert.ok(returnedVote);const returnedBallots=sqlite.prepare('SELECT ordinary_npc_id FROM gameplay_social_npc_ballots WHERE vote_id=?').all(returnedVote.vote_id);
      assert.equal(returnedBallots.length,7);assert.equal(new Set(returnedBallots.map(x=>x.ordinary_npc_id)).size,7);assert.ok(returnedBallots.every(x=>x.ordinary_npc_id!==target));
      assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=? AND recognized_outcome=?').get(id,recognized).n,1);
      console.log(tree+' ORDINARY_DESKTOP_NPC_PERSISTED_CYCLE_BROWSER_PASS');
     }
    }
    if(entryPricing){assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE entry_id=?').get(id+':entry-debit:fee').n,1);console.log(tree+(playerNpcIncoming?' ORDINARY_INCOMING_PRICE_BROWSER_PASS':' ORDINARY_OUTGOING_PRICE_BROWSER_PASS'));}
    if(heldOwn)console.log(tree+' ORDINARY_PLAYER_NPC_RELOAD_DURING_READ_BROWSER_PASS');
    console.log(tree+' ORDINARY_PLAYER_NPC_HISTORY_BROWSER_PASS');
    if(outgoingChallengeAckLoss){
     assert.equal(id,challengeAckProof);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_battles').get().n,1);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates').get().n,1);
     assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').get(id).n,1);
     assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE battle_id=? AND reason='battle_entry'").get(id).n,1);
     console.log(tree+' ORDINARY_PLAYER_NPC_CHALLENGE_ACK_LOSS_BROWSER_PASS');
    }
    if(playerNpcIncoming)console.log(tree+' ORDINARY_INCOMING_NPC_BROWSER_PASS');
    console.log(tree+(playerNpcAuthored?' ORDINARY_PLAYER_NPC_AUTHORED_BROWSER_PASS':playerNpcDraw?' ORDINARY_PLAYER_NPC_DRAW_BROWSER_PASS':' ORDINARY_PLAYER_NPC_DIRECT_BROWSER_PASS'));
   }
   if(playerNpcDirect&&!playerNpcIncoming&&!playerNpcDraw){
    // Existing outgoing personal path, a distinct eligible NPC. The only
    // additional gameplay action is the ordinary challenge; never submit a turn.
    const expiryNpc='npc_sad',expiryText='Время на ход вышло. Бой завершён без победителя.';
    await A.bringToFront();assert.equal(await A.evaluate(()=>document.hidden),false);
    await A.locator('.sb-opponent option[value="'+expiryNpc+'"]').waitFor({state:'attached',timeout:15000});
    const oldIds=sqlite.prepare('SELECT battle_id FROM gameplay_battles ORDER BY battle_id').all().map(x=>x.battle_id);
    await A.locator('.sb-opponent').selectOption(expiryNpc);
    await A.getByRole('button',{name:'Вызвать',exact:true}).click();
    await A.waitForFunction(old=>Array.from(document.querySelectorAll('.sb-card[data-battle-id]')).some(c=>!old.includes(c.dataset.battleId)&&c.querySelector('.sb-commit')),oldIds,{timeout:15000});
    const newIds=sqlite.prepare('SELECT battle_id FROM gameplay_battles ORDER BY battle_id').all().map(x=>x.battle_id).filter(x=>!oldIds.includes(x));
    assert.equal(newIds.length,1);const expiryId=newIds[0],expiryCard=A.locator('.sb-card[data-battle-id="'+expiryId+'"]');
    assert.equal(await expiryCard.count(),1);await expiryCard.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
    const expiryState=()=>JSON.parse(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(expiryId).state_json);
    const waiting=expiryState();assert.equal(waiting.phase,'waiting');assert.equal(waiting.participants.B.id,expiryNpc);assert.ok(waiting.commits.B);assert.equal(waiting.commits.A,undefined);
    const ownExpiry=()=>A.evaluate(async id=>{
     const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
     const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
     try{return {view:await api.getBattle(id),own:await api.listBattles()};}finally{api.dispose();}
    },expiryId);
    const active=await ownExpiry();assert.equal(active.view.battleId,expiryId);assert.equal(active.view.phase,'waiting');assert.equal(active.own.battles.find(x=>x.battleId===expiryId)?.awaitingMyAction,true);
    if(entryPricing)assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_ledger WHERE entry_id=?').get(expiryId+':entry-debit:fee').n,1);
    const afterCreate=await readOrdinaryProgressSnapshot(db);
    const counts=()=>({result:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').get(expiryId).n,vote:sqlite.prepare('SELECT COUNT(*) n FROM gameplay_social_votes WHERE battle_id=?').get(expiryId).n,ownCommit:sqlite.prepare("SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side='A'").get(expiryId).n});
    assert.deepEqual(counts(),{result:0,vote:0,ownCommit:0});
    // The fixture's existing ten-minute native deadline exceeds its five-minute
    // signing skew. Playwright fixed Date (not timer control), in bounded
    // increments, preserves valid signed reads while aligning fixture clocks.
    // The existing scheduler uses process Date.now for native expiry.
    const end=waiting.deadlineAt+1;assert.ok(end>clock);
    for(const p of pages)assert.ok(Math.abs(await p.evaluate(()=>Date.now())-clock)<120000);
    while(clock<end){
     const step=Math.min(clock+120000,end);
     for(const p of pages){await p.clock.setFixedTime(new Date(step));assert.equal(await p.evaluate(()=>Date.now()),step);}
     clock=step;
    }
    assert.equal(clock,waiting.deadlineAt+1);
    const realNow=Date.now;
    try{Date.now=()=>clock;assert.equal(Date.now(),end);await worker.scheduled({});}finally{Date.now=realNow;}
    const expired=expiryState();assert.equal(expired.phase,'expired');assert.equal(expired.version,waiting.version+1);
    assert.deepEqual(counts(),{result:0,vote:0,ownCommit:0});assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCreate);
    const assertExpiredOwn=async()=>{
     const saved=await ownExpiry();assert.equal(saved.view.battleId,expiryId);assert.equal(saved.view.phase,'expired');
     const rows=saved.own.battles.filter(x=>x.battleId===expiryId);assert.equal(rows.length,1);assert.equal(rows[0].phase,'expired');assert.equal(rows[0].awaitingMyAction,false);
    };
    const assertExpiredCard=async()=>{
     await expiryCard.waitFor({state:'visible',timeout:15000});assert.equal(await expiryCard.count(),1);
     if(!await expiryCard.locator('.sb-body').count())await expiryCard.locator('.sb-card-head').click();
     await expiryCard.getByText(expiryText,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await expiryCard.locator('.sb-body .sb-status').innerText(),expiryText);
     assert.equal(await expiryCard.locator('.sb-commit,.sb-recognized-outcome,.sb-approved-copy').count(),0);
     assert.equal(await expiryCard.getByRole('button',{name:'Готово',exact:true}).count(),0);
    };
    await assertExpiredOwn();await assertExpiredCard();
    await reloadPhase(A,'npc-personal-expired-reopen');
    assert.equal(await A.evaluate(()=>Date.now()),end);
    await assertExpiredOwn();await assertExpiredCard();
    assert.deepEqual(expiryState(),expired);assert.deepEqual(counts(),{result:0,vote:0,ownCommit:0});assert.deepEqual(await readOrdinaryProgressSnapshot(db),afterCreate);
    assert.deepEqual(sqlite.prepare('SELECT battle_id FROM gameplay_battles ORDER BY battle_id').all().map(x=>x.battle_id),[...oldIds,expiryId].sort());
    console.log(tree+' ORDINARY_PLAYER_NPC_NATIVE_EXPIRY_BROWSER_PASS');
   }
   if(process.env.ORDINARY_BROWSER_REVOKED_RELOAD_NEGATIVE==='1'){
    // Negative control for an already-settled, previously authenticated
    // ordinary profile. Only the disposable fixture session is revoked;
    // the real signed HTTP path must refuse the NEW document's own read.
    assert.ok(playerNpcDirect&&!playerNpcDraw&&!playerNpcIncoming&&!privateChatEnabled&&!publicChatEnabled&&!mixed&&!panelLayout);
    const local=localSaves[0],savedLocal=await A.evaluate(key=>localStorage.getItem(key),local.key);
    assert.ok(savedLocal);assert.ok(await A.locator('#ordinaryNetworkBattleMount').count());
    const business=()=>({battles:sqlite.prepare('SELECT * FROM gameplay_battles ORDER BY battle_id').all(),results:sqlite.prepare('SELECT * FROM ordinary_draft_result ORDER BY sequence').all(),ledger:sqlite.prepare('SELECT * FROM ordinary_draft_ledger ORDER BY sequence').all()});
    const before=business(),beforeProgress=await readOrdinaryProgressSnapshot(db);
    assert.ok(before.results.length>=1,'positive control: same profile has a settled result');
    // Attribute the denied read to the new main-frame document, not a poll
    // from the old document that happened to finish during navigation.
    let epoch=0;const issued=new WeakMap(),writes=[];
    const navigated=frame=>{if(frame===A.mainFrame())epoch++;};
    const record=req=>{const u=new URL(req.url());if(u.origin!==origin||!u.pathname.startsWith('/v1/'))return;
     if(u.pathname==='/v1/me'&&req.method()==='GET')issued.set(req,epoch);
     if(!['GET','HEAD','OPTIONS'].includes(req.method()))writes.push(u.pathname);};
    await A.evaluate(()=>{window.__fixtureR268OldDocument=true;});
    A.on('framenavigated',navigated);A.on('request',record);
    try{
     const revoked=sqlite.prepare('UPDATE gameplay_identity_sessions SET revoked_at_ms=? WHERE session_id=? AND revoked_at_ms IS NULL').run(clock,'ordinary-browser-session-0');assert.equal(Number(revoked.changes),1);
     const denied=A.waitForResponse(r=>{const u=new URL(r.url());return u.origin===origin&&u.pathname==='/v1/me'&&r.request().method()==='GET'&&issued.get(r.request())===1&&r.status()===401;},{timeout:15000});
     const [response]=await Promise.all([denied,reloadPhase(A,'npc-personal-revoked-reload')]);
     assert.equal(epoch,1);assert.equal(await A.evaluate(()=>window.__fixtureR268OldDocument),undefined);
     assert.equal(issued.get(response.request()),1);assert.equal(response.status(),401);
     const h=await response.request().allHeaders();assert.equal(h['session-id'],'ordinary-browser-session-0');assert.ok(h['signature-nonce']);
     assert.deepEqual(await response.json(),{error:'UNAUTHORIZED'});
     await A.getByText('Сетевой вход не подтверждён. Войди штатным способом.',{exact:true}).waitFor({state:'visible',timeout:15000});
     await A.getByRole('button',{name:'Повторить подключение',exact:true}).waitFor({state:'visible',timeout:15000});
     const visible=await A.evaluate(key=>({local:localStorage.getItem(key),inert:document.getElementById('app').inert,started:Game.__S?.flags?.started===true||Game.__S?.isStarted===true,counters:['mePoints','meRep','meWins','meInfluence'].map(id=>document.getElementById(id)?.textContent),cards:document.querySelectorAll('.sb-card[data-battle-id]').length,mount:!!document.querySelector('#ordinaryNetworkBattleMount')}),local.key);
     assert.deepEqual(visible,{local:savedLocal,inert:true,started:false,counters:['—','—','—','—'],cards:0,mount:false});
     assert.deepEqual(writes,[]);assert.deepEqual(business(),before);assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeProgress);
     console.log(tree+' ORDINARY_REVOKED_SESSION_RESULT_RELOAD_NATIVE_NEGATIVE_BROWSER_PASS status='+response.status());
    }finally{A.off('request',record);A.off('framenavigated',navigated);}
   }
   for(const [i,p] of pages.entries()){
    const local=localSaves[i],checkpoint=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,local.key);
    assert.deepEqual(checkpoint.state,local.checkpoint.state);assert.deepEqual(checkpoint.economy,local.checkpoint.economy);
    await navigatePhase(p,'return-local',()=>p.getByRole('button',{name:'Вернуться в локальную игру'}).click());
    await p.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});await p.evaluate(()=>Game.UI.stopLoops());
    assert.equal(await p.evaluate(()=>Game.__S.me.name),local.name);
   }
   if(cTraceEnabled||ownMeTraceEnabled)reportTrace();
   assert.deepEqual(errors,[]);console.log(tree+' ORDINARY_PLAYER_NPC_ENTRY_BROWSER_PASS');return;
  }
  if(panelLayout){
   const tab=(p,id)=>p.locator('button[data-network-tab="'+id+'"]');
   const chat=p=>p.locator('#ordinaryNetworkPublicChat'),dm=p=>p.locator('#ordinaryNetworkPrivateChat');
   const state=async(p,id)=>{
    await p.waitForFunction(want=>document.querySelector('#ordinaryNetworkBattleMount')?.dataset.networkPanel===want,id,{timeout:15000});
    assert.equal(await tab(p,id).getAttribute('aria-pressed'),'true');
   };
   for(const p of [A,B,C]){
    await tab(p,'square').waitFor({state:'visible',timeout:15000});await state(p,'square');
    await chat(p).waitFor({state:'visible',timeout:15000});assert.equal(await dm(p).isVisible(),false);
    const viewport=p.viewportSize();assert.deepEqual(viewport,desktop?{width:1440,height:900}:{width:390,height:844});
    const rect=await tab(p,'events').boundingBox();assert.ok(rect&&rect.height>=44&&rect.y>=0&&rect.y+rect.height<=viewport.height,'bottom tabs fit actual viewport');
    const frame=await p.locator('#ordinaryNetworkUnavailable').boundingBox(),top=await p.locator('#topBar').boundingBox();
    assert.ok(frame&&top&&Math.abs(frame.y-(top.y+top.height))<=1.5&&Math.abs(frame.y+frame.height-viewport.height)<=1.5&&frame.width>=viewport.width-1,'network game occupies screen below balance');
    assert.ok(await p.evaluate(()=>{const b=document.querySelector('[data-network-tab="events"]'),r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b;}),'bottom tab hit target');
    await tab(p,'dm').click();await state(p,'dm');assert.ok(await dm(p).isVisible());assert.equal(await chat(p).isVisible(),false);
    await tab(p,'dm').click();await state(p,'square');
    await tab(p,'battles').click();await state(p,'battles');assert.ok(await p.locator('.sb-ordinary-links').isVisible());assert.equal(await chat(p).isVisible(),false);
    await tab(p,'events').click();await state(p,'events');assert.ok(await p.locator('.sp-ordinary-events').isVisible());
    await tab(p,'events').click();await state(p,'square');
   }
   // Existing keyboard support: use the already-admitted C view, no extra profile
   // and no message sends. Scope is real Chromium keyboard navigation, not Safari/AT.
   if(engine===chromium){
    const picker=chat(C).locator('.ordinary-network-sticker-picker');
    const toggle=chat(C).getByRole('button',{name:'Стикеры',exact:true});
    const search=picker.getByRole('searchbox',{name:'Поиск по стикерам'});
    const all=picker.getByRole('button',{name:'Все',exact:true});
    const recent=picker.getByRole('button',{name:'Недавние',exact:true});
    const favorites=picker.getByRole('button',{name:'Избранные',exact:true});
    const title='Я в домике',alt='Эхо уютно укрылась в капюшоне рядом с чёрным котом.';
    const card=picker.locator('article').filter({hasText:title});
    const favorite=card.getByRole('button',{name:'В избранное: '+title,exact:true});
    const favorited=card.getByRole('button',{name:'Убрать из избранного: '+title,exact:true});
    const messages=()=>['ordinary_draft_public_messages','ordinary_draft_private_messages','ordinary_draft_message_operation'].map(t=>sqlite.prepare('SELECT * FROM '+t+' ORDER BY rowid').all());
    const beforeMessages=messages(),beforeProgress=await readOrdinaryProgressSnapshot(db);
    const focused=async target=>assert.equal(await target.evaluate(el=>el.getRootNode().activeElement===el),true,'native keyboard focus must remain on the intended logical control');
    const keyTo=async(key,target)=>{await C.keyboard.press(key);await focused(target);};
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await picker.isVisible(),false);
    await toggle.focus();await focused(toggle); // initial anchor only
    const unavailableTitle='О, свои!',unavailableAlt='Блик широко улыбается и показывает на собеседника, рядом выглядывает чёрный кот.';
    const targetAsset=url=>{try{return decodeURIComponent(url.pathname).endsWith('/Блик_01_Привет.png');}catch{return false;}};
    let assetFailures=0;
    const breakAsset=async route=>{assetFailures++;await route.abort('failed');};
    await C.route(targetAsset,breakAsset);
    try{
     await C.keyboard.press('Enter');assert.equal(await toggle.getAttribute('aria-expanded'),'true');
     await search.waitFor({state:'visible'});await keyTo('Tab',search);
     await C.keyboard.insertText(unavailableTitle);
     const failed=picker.locator('article').filter({hasText:unavailableTitle});
     assert.equal(await failed.count(),1);
     await failed.scrollIntoViewIfNeeded();
     await failed.getByText(unavailableAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.ok(assetFailures>=1,'the actual canonical image request failed');
     assert.equal(await failed.locator('img').count(),0);
     await focused(search);
    }finally{await C.unroute(targetAsset,breakAsset);}
    await C.keyboard.press('Control+A');await C.keyboard.insertText(title);
    assert.equal(await picker.locator('article').count(),1);
    assert.equal(await card.getByAltText(alt,{exact:true}).count(),1);
    assert.ok(decodeURIComponent(await card.getByAltText(alt,{exact:true}).getAttribute('src')).endsWith('/Эхо_03_Уют.png'));
    const healthyImage=card.getByAltText(alt,{exact:true});
    assert.equal(await healthyImage.getAttribute('loading'),'lazy');
    assert.equal(await healthyImage.getAttribute('decoding'),'async');
    await healthyImage.scrollIntoViewIfNeeded();
    const healthyHandle=await healthyImage.elementHandle();assert.ok(healthyHandle);
    await C.waitForFunction(el=>el.isConnected&&el.complete&&el.naturalWidth>0,healthyHandle,{timeout:15000});
    assert.equal(await card.locator('.art span').isVisible(),false);
    await focused(search);
    console.log(tree+' ORDINARY_STICKER_LAZY_ASSET_ALT_FALLBACK_BROWSER_PASS');
    await keyTo('Tab',all);await keyTo('Tab',recent);await keyTo('Tab',favorites);await keyTo('Tab',favorite);
    const oldFavorite=await favorite.elementHandle();assert.ok(oldFavorite);
    await C.keyboard.press('Space');
    assert.equal(await oldFavorite.evaluate(el=>el.isConnected),false);
    assert.equal(await favorited.getAttribute('aria-pressed'),'true');await focused(favorited);
    await keyTo('Shift+Tab',favorites);
    const oldFilter=await favorites.elementHandle();assert.ok(oldFilter);
    await C.keyboard.press('Space');
    assert.equal(await oldFilter.evaluate(el=>el.isConnected),false);
    assert.equal(await favorites.getAttribute('aria-pressed'),'true');await focused(favorites);
    assert.equal(await picker.locator('article').count(),1);
    assert.equal(await card.getByAltText(alt,{exact:true}).count(),1);
    assert.equal(await favorited.getAttribute('aria-pressed'),'true');
    // Removing the last visible favorite destroys the focused action.
    // The selected filter is the stable, reachable fallback; no send or navigation.
    await keyTo('Tab',favorited);
    const removingFavorite=await favorited.elementHandle();assert.ok(removingFavorite);
    await C.keyboard.press('Space');
    assert.equal(await removingFavorite.evaluate(el=>el.isConnected),false);
    assert.equal(await picker.locator('article').count(),0);
    assert.ok(await picker.getByText('Ничего не найдено.',{exact:true}).isVisible());
    assert.equal(await favorites.getAttribute('aria-pressed'),'true');await focused(favorites);
    console.log(tree+' ORDINARY_STICKER_PICKER_LAST_FAVORITE_FOCUS_BROWSER_PASS');
    await keyTo('Shift+Tab',recent);await keyTo('Shift+Tab',all);await keyTo('Shift+Tab',search);await keyTo('Shift+Tab',toggle);
    await C.keyboard.press('Enter');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');assert.equal(await picker.isVisible(),false);
    assert.deepEqual(messages(),beforeMessages);assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeProgress);
    console.log(tree+' ORDINARY_STICKER_PICKER_KEYBOARD_FOCUS_BROWSER_PASS');
   }
   const pub='Настоящая площадь',secret='Настоящая личка';
   await chat(B).getByRole('textbox',{name:'Сообщение в общий сетевой чат'}).fill(pub);
   await chat(B).getByRole('button',{name:'Заслать',exact:true}).click();
   await chat(A).getByText(pub,{exact:true}).waitFor({state:'visible',timeout:15000});
   await chat(A).getByRole('button',{name:'Личное сообщение: Fictional Bravo',exact:true}).click();await state(A,'dm');
   const privateComposer=dm(A).getByRole('textbox',{name:'Личное сетевое сообщение'}),privateSend=dm(A).getByRole('button',{name:'Заслать',exact:true});
   await privateComposer.fill(secret);
   let recoveredPrivateTextId=null;
   if(engine===chromium){
    // The existing first private text (not an extra message). Lose only
    // genuine upstream ACKs, then retry the same draft with one manual click.
    const textLoss={sessionId:'ordinary-browser-session-0',sender:'ordinary-network-'+a,recipient:'ordinary-network-'+b,text:secret,attempts:[],intercepted:[],routeError:false};
    privateTextAckLoss=textLoss;
    const endpoint=origin+'/v1/ordinary/private-messages';
    const loseTextAck=async route=>{
     try{
      const request=route.request(),headers=await request.allHeaders(),raw=request.postDataBuffer();
      if(request.method()!=='POST'||request.url()!==endpoint||headers['session-id']!==textLoss.sessionId||!raw){await route.continue();return;}
      const op=JSON.parse(raw.toString('utf8'));
      if(op.type!=='message.create'||op.recipientActorId!==textLoss.recipient||op.content?.text!==textLoss.text){await route.continue();return;}
      const envelope={url:request.url(),method:request.method(),body:raw.toString('base64'),session:headers['session-id'],nonce:headers['signature-nonce'],signature:headers.signature,timestamp:headers['signature-timestamp']};
      assert.ok(envelope.nonce&&envelope.signature&&envelope.timestamp);
      const i=textLoss.intercepted.push(envelope)-1;
      if(i>=3){await route.continue();return;}
      const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
      assert.equal(upstream.url(),endpoint);assert.equal(upstream.status(),200);
      const ack=await upstream.json();assert.equal(textLoss.attempts.length,i+1);
      const actual=textLoss.attempts[i];
      assert.ok(JSON.stringify(actual.envelope)===JSON.stringify(envelope));
      assert.deepEqual(actual.ack,ack);assert.ok(actual.saved&&actual.receipt&&actual.consumed===1);
      actual.drop=true;await route.abort('failed');
     }catch{textLoss.routeError=true;await route.abort('failed').catch(()=>{});}
    };
    try{
     await A.route(endpoint,loseTextAck);
     await privateSend.click();
     const error=dm(A).getByText('Не удалось подтвердить отправку.',{exact:true});
     await error.waitFor({state:'visible',timeout:20000});
     await A.waitForFunction(()=>{const b=document.querySelector('#ordinaryNetworkPrivateChat form.chatInputRow button[type="submit"]');return b&&!b.disabled;},null,{timeout:15000});
     assert.equal(await privateComposer.getAttribute('type'),'text');
     assert.equal(await privateComposer.evaluate(el=>el.value),secret);
     assert.equal(await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).getAttribute('aria-pressed'),'true');
     assert.equal(textLoss.routeError,false);assert.equal(textLoss.intercepted.length,3);assert.equal(textLoss.attempts.length,3);
     assert.ok(textLoss.attempts.every(x=>x.drop&&x.status===200&&x.signed&&x.consumed===1));
     assert.equal(new Set(textLoss.attempts.map(x=>x.body)).size,1);assert.equal(new Set(textLoss.attempts.map(x=>x.nonce)).size,3);
     const first=textLoss.attempts[0],op=JSON.parse(first.body);
     assert.ok(first.ack.ok&&first.ack.message.messageId);assert.equal(first.ack.clientOperationId,op.clientOperationId);
     assert.deepEqual(op,{type:'message.create',clientOperationId:op.clientOperationId,recipientActorId:textLoss.recipient,content:{text:secret}});
     assert.deepEqual(first.saved,{message_id:first.ack.message.messageId,recipient_actor_id:textLoss.recipient,text:secret,sticker_id:null,client_operation_id:op.clientOperationId});
     assert.deepEqual(first.receipt,{kind:'private.create',entity_id:first.ack.message.messageId});
     for(const attempt of textLoss.attempts){assert.deepEqual(attempt.ack,first.ack);assert.deepEqual(attempt.saved,first.saved);assert.deepEqual(attempt.receipt,first.receipt);}
     const rows=()=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_messages WHERE author_actor_id=? AND client_operation_id=?').get(textLoss.sender,op.clientOperationId).n;
     const receipts=()=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(textLoss.sender,op.clientOperationId).n;
     assert.equal(rows(),1);assert.equal(receipts(),1);
     await privateSend.click(); // untouched draft, same recipient
     await A.waitForFunction(()=>{const el=document.querySelector('#ordinaryNetworkPrivateChat form.chatInputRow input');return el&&el.value==='';},null,{timeout:15000});
     await error.waitFor({state:'hidden',timeout:15000});
     assert.equal(textLoss.routeError,false);assert.equal(textLoss.intercepted.length,4);assert.equal(textLoss.attempts.length,4);
     const recovered=textLoss.attempts[3];assert.ok(JSON.stringify(recovered.envelope)===JSON.stringify(textLoss.intercepted[3]));
     assert.equal(recovered.drop,false);assert.equal(recovered.status,200);assert.equal(recovered.signed,true);assert.equal(recovered.consumed,1);
     assert.equal(recovered.body,first.body);assert.equal(new Set(textLoss.attempts.map(x=>x.nonce)).size,4);
     assert.deepEqual(recovered.ack,first.ack);assert.deepEqual(recovered.saved,first.saved);assert.deepEqual(recovered.receipt,first.receipt);
     assert.equal(rows(),1);assert.equal(receipts(),1);
     assert.equal(await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).getAttribute('aria-pressed'),'true');
     recoveredPrivateTextId=first.ack.message.messageId;
     const recoveredRow=dm(A).locator('article[data-message-id="'+recoveredPrivateTextId+'"]');
     await recoveredRow.getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await recoveredRow.count(),1);
     const outsiderMail=await C.evaluate(async ()=>{
      const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
      const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
      try{return await api.listOrdinaryPrivateMessages(0);}finally{api.dispose();}
     });
     assert.ok(Array.isArray(outsiderMail.messages));assert.ok(!outsiderMail.messages.some(m=>m.messageId===recoveredPrivateTextId));
     assert.equal(await C.locator('article[data-message-id="'+recoveredPrivateTextId+'"]').count(),0);
    }finally{privateTextAckLoss=null;await A.unroute(endpoint,loseTextAck);}
   }else await privateSend.click();
   await dm(A).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
   await tab(B,'dm').click();await state(B,'dm');
   await dm(B).getByRole('button',{name:'Fictional Alpha',exact:true}).click();
   await dm(B).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
   const privateId=await dm(A).locator('article').filter({hasText:secret}).getAttribute('data-message-id');
   if(recoveredPrivateTextId){
    assert.equal(privateId,recoveredPrivateTextId);
    const sameB=dm(B).locator('article[data-message-id="'+privateId+'"]');
    await sameB.getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await sameB.count(),1);
    console.log(tree+' ORDINARY_PRIVATE_TEXT_LOST_ACK_RECOVERY_BROWSER_PASS');
   }
   const ownPrivate=dm(A).locator('article[data-message-id="'+privateId+'"]');
   const editPrivate=async()=>{
    await ownPrivate.click({button:'right'});await ownPrivate.getByRole('button',{name:'Редактировать',exact:true}).click();
    await ownPrivate.getByRole('textbox',{name:'Изменить сообщение',exact:true}).fill('Личка после правки');
    await ownPrivate.getByRole('button',{name:'Сохранить',exact:true}).click();
   };
   if(engine===chromium){
    // Hold one real B poll before its server dispatch; the existing A edit
    // completes first, then focused B receives that exact persisted revision.
    const match=url=>url.origin===origin&&url.pathname==='/v1/ordinary/private-messages';
    let got,release,held=false,routeError=false,timer;
    const acquired=new Promise(resolve=>{got=resolve;});
    const released=new Promise(resolve=>{release=resolve;});
    const heldRead=async route=>{
     try{
      if(held||route.request().method()!=='GET'){await route.continue();return;}
      held=true;got(true);await released;
      await route.continue();
     }catch{routeError=true;got(false);await route.abort('failed').catch(()=>{});}
    };
    const rows=()=>sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_messages').get().n;
    const beforeRows=rows();
    const contact=dm(B).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:'Fictional Alpha',exact:true});
    await B.route(match,heldRead);
    try{
     try{assert.equal(await Promise.race([acquired,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('private poll not held')),10000)})]),true);}finally{clearTimeout(timer);}
     await editPrivate();
     await ownPrivate.getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
     await B.bringToFront();assert.equal(await B.evaluate(()=>document.hidden||!document.hasFocus()),false);
     await state(B,'dm');await contact.focus();
     assert.equal(await contact.evaluate(el=>document.activeElement===el),true);
     assert.equal(await contact.getAttribute('aria-pressed'),'true');
     const oldContact=await contact.elementHandle();assert.ok(oldContact);
     release();
     const revised=dm(B).locator('article[data-message-id="'+privateId+'"]');
     await revised.getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.equal(await revised.count(),1);assert.equal(rows(),beforeRows);
     assert.equal(await oldContact.evaluate(el=>el.isConnected),false);
     assert.equal(await contact.count(),1);assert.equal(await contact.getAttribute('aria-pressed'),'true');
     assert.equal(await contact.evaluate(el=>document.activeElement===el),true);
     assert.equal(routeError,false);
     console.log(tree+' ORDINARY_PRIVATE_CONTACT_POLL_FOCUS_BROWSER_PASS');
    }finally{release();await B.unroute(match,heldRead);}
   }else await editPrivate();
   await dm(B).getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
   const sendSticker=async(p,area,title)=>{
    await area(p).getByRole('button',{name:'Стикеры',exact:true}).click();
    await area(p).locator('.ordinary-network-sticker-picker article').filter({hasText:title}).getByRole('button',{name:'Отправить: '+title,exact:true}).click();
   };
   const privateAlt='Эхо уютно укрылась в капюшоне рядом с чёрным котом.';
   // The existing private send, with its first three genuine ACKs lost
   // after persistence. The fourth attempt is only the ordinary picker UI.
   const loss={sessionId:'ordinary-browser-session-0',sender:'ordinary-network-'+a,recipient:'ordinary-network-'+b,stickerId:'046-0012',attempts:[],intercepted:[],routeError:false};
   privateStickerAckLoss=loss;
   const stickerRouteUrl=origin+'/v1/ordinary/private-messages';
   const loseAckRoute=async route=>{
    try{
     const request=route.request(),headers=await request.allHeaders(),body=request.postDataBuffer();
     if(request.method()!=='POST'||request.url()!==stickerRouteUrl||headers['session-id']!==loss.sessionId||!body){await route.continue();return;}
     const op=JSON.parse(body.toString('utf8'));
     if(op.type!=='message.create'||op.recipientActorId!==loss.recipient||op.content?.stickerId!==loss.stickerId){await route.continue();return;}
     const envelope={url:request.url(),method:request.method(),body:body.toString('base64'),session:headers['session-id'],nonce:headers['signature-nonce'],signature:headers.signature,timestamp:headers['signature-timestamp']};
     assert.ok(envelope.nonce&&envelope.signature&&envelope.timestamp,'missing original signed envelope');
     const i=loss.intercepted.push(envelope)-1;
     if(i>=3){await route.continue();return;}
     // No URL, method, header or body overrides. One real upstream request
     // per actual browser attempt; never deliver a mock ACK or close its socket.
     const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
     assert.equal(upstream.url(),stickerRouteUrl);assert.equal(upstream.status(),200);
     const ack=await upstream.json();
     assert.equal(loss.attempts.length,i+1);
     const actual=loss.attempts[i];
     assert.ok(JSON.stringify(actual.envelope)===JSON.stringify(envelope),'upstream did not preserve original signed envelope');
     assert.deepEqual(actual.ack,ack);assert.ok(actual.saved&&actual.receipt&&actual.consumed===1);
     actual.drop=true;await route.abort('failed');
    }catch{
     loss.routeError=true;
     await route.abort('failed').catch(()=>{});
    }
   };
   const pickerA=dm(A).locator('.ordinary-network-sticker-picker'),retrySticker=pickerA.getByRole('button',{name:'Отправить: Я в домике',exact:true});
   try{
    await A.route(stickerRouteUrl,loseAckRoute);
    await sendSticker(A,dm,'Я в домике');
    await pickerA.getByText('Не удалось отправить. Проверьте соединение.',{exact:true}).waitFor({state:'visible',timeout:20000});
    await dm(A).getByText('Не удалось подтвердить стикер.',{exact:true}).waitFor({state:'visible',timeout:15000});
    assert.equal(await pickerA.isVisible(),true);assert.equal(await retrySticker.isEnabled(),true);
    assert.equal(await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(loss.routeError,false);assert.equal(loss.intercepted.length,3);assert.equal(loss.attempts.length,3);assert.ok(loss.attempts.every(x=>x.drop&&x.status===200&&x.signed&&x.consumed===1));
    assert.equal(new Set(loss.attempts.map(x=>x.body)).size,1);assert.equal(new Set(loss.attempts.map(x=>x.nonce)).size,3);
    const first=loss.attempts[0],op=JSON.parse(first.body);
    assert.ok(first.ack.ok&&first.ack.message.messageId);assert.equal(first.ack.clientOperationId,op.clientOperationId);
    assert.deepEqual(op,{type:'message.create',clientOperationId:op.clientOperationId,recipientActorId:loss.recipient,content:{stickerId:loss.stickerId}});
    assert.deepEqual(first.saved,{message_id:first.ack.message.messageId,recipient_actor_id:loss.recipient,sticker_id:loss.stickerId,client_operation_id:op.clientOperationId});
    assert.deepEqual(first.receipt,{kind:'private.create',entity_id:first.ack.message.messageId});
    for(const attempt of loss.attempts){assert.deepEqual(attempt.ack,first.ack);assert.deepEqual(attempt.saved,first.saved);assert.deepEqual(attempt.receipt,first.receipt);}
    const entityCount=()=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_messages WHERE author_actor_id=? AND client_operation_id=?').get(loss.sender,op.clientOperationId).n;
    const receiptCount=()=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(loss.sender,op.clientOperationId).n;
    assert.equal(entityCount(),1);assert.equal(receiptCount(),1);
    await retrySticker.click();
    await pickerA.waitFor({state:'hidden',timeout:15000});
    assert.equal(loss.routeError,false);assert.equal(loss.intercepted.length,4);assert.equal(loss.attempts.length,4);const recovered=loss.attempts[3];
    assert.ok(JSON.stringify(recovered.envelope)===JSON.stringify(loss.intercepted[3]),'normal fourth request changed signed envelope');
    assert.equal(recovered.drop,false);assert.equal(recovered.status,200);assert.equal(recovered.signed,true);assert.equal(recovered.consumed,1);
    assert.equal(recovered.body,first.body);assert.equal(new Set(loss.attempts.map(x=>x.nonce)).size,4);
    assert.deepEqual(recovered.ack,first.ack);assert.deepEqual(recovered.saved,first.saved);assert.deepEqual(recovered.receipt,first.receipt);
    assert.equal(entityCount(),1);assert.equal(receiptCount(),1);
    for(const p of [A,B]){
     const recoveredRow=dm(p).locator('#ordinaryNetworkPrivateChatLog article[data-message-id="'+first.ack.message.messageId+'"]');
     await recoveredRow.getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await recoveredRow.count(),1);
    }
    await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
    assert.equal(await C.locator('article[data-message-id="'+first.ack.message.messageId+'"]').count(),0);
    const outsiderMail=await C.evaluate(async ()=>{
     const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
     const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
     try{return await api.listOrdinaryPrivateMessages(0);}finally{api.dispose();}
    });
    assert.ok(Array.isArray(outsiderMail.messages));assert.ok(!outsiderMail.messages.some(m=>m.messageId===first.ack.message.messageId));
    assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM ordinary_draft_private_messages WHERE sticker_id='046-0012'").get().n,1);
    console.log(tree+' ORDINARY_PRIVATE_STICKER_LOST_ACK_RECOVERY_BROWSER_PASS');
   }finally{privateStickerAckLoss=null;await A.unroute(stickerRouteUrl,loseAckRoute);}
   await dm(B).locator('#ordinaryNetworkPrivateChatLog').getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
   const dmSticker=sqlite.prepare("SELECT message_id FROM ordinary_draft_private_messages WHERE sticker_id='046-0012'").get().message_id;
   await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
   assert.equal(await C.locator('article[data-message-id="'+privateId+'"],article[data-message-id="'+dmSticker+'"]').count(),0);
   assert.equal(await C.getByText('Личка после правки',{exact:true}).count(),0);
   for(const p of [A,B]){await tab(p,'square').click();await state(p,'square');}
   const ownPublic=chat(B).locator('article').filter({hasText:pub});
   await ownPublic.click({button:'right'});await ownPublic.getByRole('button',{name:'Редактировать',exact:true}).click();
   await ownPublic.getByRole('textbox',{name:'Изменить сообщение',exact:true}).fill('Площадь после правки');
   await ownPublic.getByRole('button',{name:'Сохранить',exact:true}).click();
   await chat(A).getByText('Площадь после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
   const publicAlt='Блик широко улыбается и показывает на собеседника, рядом выглядывает чёрный кот.';
   let focusObservation=null;
   const publicStickerRows=()=>sqlite.prepare("SELECT message_id FROM ordinary_draft_public_messages WHERE sticker_id='046-0001' ORDER BY message_id").all().map(row=>row.message_id);
   if(engine===chromium){
    await A.bringToFront();assert.equal(await A.evaluate(()=>document.hidden),false);
    const opener=chat(A).getByRole('button',{name:'Стикеры',exact:true});
    const picker=chat(A).locator('.ordinary-network-sticker-picker');
    const search=picker.getByRole('searchbox',{name:'Поиск по стикерам'});
    const card=picker.locator('article').filter({hasText:'О, свои!'});
    const favorite=card.getByRole('button',{name:'В избранное: О, свои!',exact:true});
    const send=card.getByRole('button',{name:'Отправить: О, свои!',exact:true});
    const focused=async target=>assert.equal(await target.evaluate(el=>el.getRootNode().activeElement===el),true);
    const keyTo=async(key,target)=>{await A.keyboard.press(key);await focused(target);};
    const before=publicStickerRows();
    await opener.focus();await focused(opener);
    await A.keyboard.press('Enter');assert.equal(await opener.getAttribute('aria-expanded'),'true');
    await keyTo('Tab',search);await A.keyboard.insertText('О, свои!');
    assert.equal(await picker.locator('article').count(),1);
    await keyTo('Tab',picker.getByRole('button',{name:'Все',exact:true}));
    await keyTo('Tab',picker.getByRole('button',{name:'Недавние',exact:true}));
    await keyTo('Tab',picker.getByRole('button',{name:'Избранные',exact:true}));
    await keyTo('Tab',favorite);await keyTo('Tab',send);
    await A.keyboard.press('Enter');
    await picker.waitFor({state:'hidden',timeout:15000});
    await A.waitForFunction(()=>{const b=document.querySelector('#ordinaryNetworkPublicChat form.chatInputRow button[aria-expanded]');return b&&!b.disabled&&b.getAttribute('aria-expanded')==='false';},null,{timeout:15000});
    await state(A,'square');assert.equal(await opener.isVisible(),true);
    const focus=await opener.evaluate(el=>({opener:el===document.activeElement,body:document.activeElement===document.body,visible:el.getClientRects().length>0}));
    assert.equal(focus.visible,true);
    const afterRows=publicStickerRows();assert.equal(afterRows.length,before.length+1);
    const added=afterRows.filter(id=>!before.includes(id));assert.equal(added.length,1);
    focusObservation={focus,id:added[0]};
   }else await sendSticker(A,chat,'О, свои!');
   for(const p of [A,B,C])await chat(p).locator('#ordinaryNetworkPublicChatLog').getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
   if(focusObservation){
    for(const p of [A,B,C]){
     const row=chat(p).locator('article[data-message-id="'+focusObservation.id+'"]');
     await row.getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await row.count(),1);
    }
    assert.equal(focusObservation.focus.opener,true,'keyboard ACK must restore the same visible sticker opener');
    console.log(tree+' ORDINARY_STICKER_ACK_KEYBOARD_FOCUS_RESTORED_BROWSER_PASS');
   }
   const moved='Через панель в личку';
   await chat(A).getByRole('textbox',{name:'Сообщение в общий сетевой чат'}).fill(moved);
   await chat(A).getByRole('button',{name:'Заслать',exact:true}).click();
   const source=chat(A).locator('article').filter({hasText:moved});await source.waitFor({state:'visible',timeout:15000});
   const sourceId=await source.getAttribute('data-message-id');
   await source.click({button:'right'});await source.getByRole('button',{name:'Перенести в личку',exact:true}).click();
   const sourceRow=chat(A).locator('article[data-message-id="'+sourceId+'"]');
   await sourceRow.getByLabel('Получатель личного сообщения').selectOption({label:'Fictional Bravo'});
   await sourceRow.getByRole('button',{name:'Перенести',exact:true}).click();
   await sourceRow.getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
   const movedId=sqlite.prepare('SELECT private_message_id FROM ordinary_draft_message_move WHERE original_message_id=?').get(sourceId).private_message_id;
   await tab(B,'dm').click();await state(B,'dm');
   await dm(B).locator('article[data-message-id="'+movedId+'"]').getByText(moved,{exact:true}).waitFor({state:'visible',timeout:15000});
   await tab(B,'dm').click();await state(B,'square');
   assert.equal(await C.locator('article[data-message-id="'+movedId+'"]').count(),0);
   await A.locator('.sb-opponent').selectOption(b);
   await A.getByRole('button',{name:'Вызвать',exact:true}).click();
   const cardA=A.locator('.sb-card').first();await cardA.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
   const id=await cardA.getAttribute('data-battle-id');assert.ok(id);
    await A.waitForFunction(id=>{
     const panel=document.getElementById('ordinaryNetworkPublicChat');
     const block=document.getElementById('socialBattlesBlock');
     const form=panel?.querySelector('form.chatInputRow');
     const card=block?.querySelector('.sb-card[data-battle-id="'+id+'"]');
     const head=card?.querySelector('.sb-card-head');
     if(!panel||!block||!form||!head||block.parentElement!==panel||block.nextElementSibling!==form)return false;
     const r=head.getBoundingClientRect(),mount=document.getElementById('ordinaryNetworkBattleMount').getBoundingClientRect();
     const x=r.left+r.width/2,y=r.top+r.height/2;
     return y>=mount.top&&y<=mount.bottom&&head.contains(document.elementFromPoint(x,y));
    },id,{timeout:15000});
    assert.equal(await A.locator('#socialBattlesBlock').count(),1);
    console.log(tree+' ORDINARY_CARD_ABOVE_COMPOSER_BROWSER_PASS');
   await cardA.getByLabel('Тип атаки',{exact:true}).selectOption('N');await cardA.getByLabel('Тип защиты',{exact:true}).selectOption('C');
   await cardA.getByRole('button',{name:'Готово',exact:true}).click();
   await A.waitForFunction(id=>Game.SocialBattles.controller.state.views.get(id)?.selfCommitted===true,id,{timeout:15000});
   await reloadPhase(B,'panels-resume-own-battle');await tab(B,'battles').waitFor({state:'visible',timeout:15000});
   await tab(B,'battles').click();await state(B,'battles');
   const own=B.locator('#ordinaryNetworkOwnBattles [data-battle-id="'+id+'"]');
   await own.getByRole('button',{name:'Показать в чате',exact:true}).click({timeout:15000});await state(B,'square');
   const cardB=B.locator('.sb-card[data-battle-id="'+id+'"]');await cardB.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
   await cardB.getByLabel('Тип атаки',{exact:true}).selectOption('T');await cardB.getByLabel('Тип защиты',{exact:true}).selectOption('S');
   await cardB.getByRole('button',{name:'Готово',exact:true}).click();
   await B.waitForFunction(id=>Game.SocialBattles.controller.state.views.get(id)?.revealed===true,id,{timeout:15000});
   await tab(C,'events').click();await state(C,'events');
   const voteId=sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id;
   const event=C.locator('#ordinaryNetworkEvents [data-vote-id="'+voteId+'"]');
   await event.getByRole('button',{name:'Показать в чате',exact:true}).click({timeout:15000});await state(C,'square');
   await C.locator('#socialSpectatorRoot .sp-card[data-battle-id="'+id+'"]').waitFor({state:'visible',timeout:15000});
   const ballot=C.locator('#socialSpectatorRoot .sp-card[data-battle-id="'+id+'"]');
   assert.equal(await ballot.count(),1);
   await ballot.locator('.sp-vote-button[data-vote-choice="B"]').click();
   await C.waitForFunction(()=>Game.SocialBattles.controller.state.me?.ordinaryProgress?.progress?.points===9,null,{timeout:15000});
   const deadline=sqlite.prepare('SELECT deadline_at_ms FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(voteId).deadline_at_ms;
   clock=deadline+1;await worker.scheduled({},env);await worker.scheduled({},env);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id=?').get(id).n,1);
   const finalVote=sqlite.prepare('SELECT final_choice,count_a,count_b FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(voteId);
   assert.equal(finalVote.final_choice,'B');assert.equal(finalVote.count_a+finalVote.count_b,7);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_social_npc_ballots WHERE vote_id=?').get(voteId).n,6);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_social_ballots WHERE vote_id=?').get(voteId).n,1);
   for(const p of [A,B,C]){
    await reloadPhase(p,'panels-final-history');await tab(p,'events').waitFor({state:'visible',timeout:15000});
    await tab(p,'events').click();await state(p,'events');
    const eventRow=p.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]');
    await eventRow.waitFor({state:'visible',timeout:15000});assert.equal(await eventRow.count(),1);
   }
   // The existing system trophy mailbox is derived from each signed own final view, never shared automatically.
   const beforeTrophy={public:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages').get().n,private:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_messages').get().n,result:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n};
   for(const [p,result] of [[A,'Поражение'],[B,'Победа']]){
    await tab(p,'dm').click();await state(p,'dm');
    await dm(p).getByRole('button',{name:'🏆 Трофеи',exact:true}).click();
    const trophy=dm(p).locator('.ordinaryTrophy[data-trophy-id="'+id+'"]');
    await trophy.waitFor({state:'visible',timeout:15000});assert.equal(await trophy.count(),1);
    assert.equal(await trophy.locator('.ordinaryTrophyResult').textContent(),result);
    assert.equal(await trophy.locator('.ordinaryTrophyLine').count(),4);
    assert.equal(await trophy.locator('.ordinaryTrophyNotice').textContent(),'Подтверждённая сетевая история');
    assert.ok(await trophy.getByRole('button',{name:'Поделиться',exact:true}).isVisible());
    assert.equal(await trophy.getByRole('button',{name:'В чат',exact:true}).count(),trophyShareEnabled?1:0);
   }
   await tab(C,'dm').click();await state(C,'dm');
   await dm(C).getByRole('button',{name:'🏆 Трофеи',exact:true}).click();
   await dm(C).getByText('Здесь появятся карточки твоих завершённых споров.',{exact:true}).waitFor({state:'visible',timeout:15000});
   assert.equal(await dm(C).locator('.ordinaryTrophy[data-trophy-id="'+id+'"]').count(),0);
   await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).click();
   await dm(A).getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
   assert.deepEqual({public:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages').get().n,private:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_messages').get().n,result:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n},beforeTrophy);
   console.log(tree+' ORDINARY_NETWORK_TROPHY_INBOX_BROWSER_PASS');
   if(trophyShareEnabled){
    const trophy=dm(B).locator('#ordinaryNetworkPrivateChatLog > .ordinaryTrophy[data-trophy-id="'+id+'"]');
    const publishedCount=()=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE trophy_battle_id=?').get(id).n;
    await trophy.getByRole('button',{name:'В чат',exact:true}).click();
    let preview=trophy.locator('.ordinaryTrophySharePreview');await preview.waitFor({state:'visible',timeout:15000});
    assert.equal(await preview.locator('.ordinaryTrophyLine').count(),0);assert.equal(publishedCount(),0);
    await preview.getByRole('button',{name:'Отмена',exact:true}).click();assert.equal(await preview.count(),0);assert.equal(publishedCount(),0);
    await trophy.getByRole('button',{name:'В чат',exact:true}).click();preview=trophy.locator('.ordinaryTrophySharePreview');
    await preview.getByRole('button',{name:'Подтвердить публикацию',exact:true}).click();
    await trophy.getByRole('button',{name:'В чате',exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(publishedCount(),1);
    const publishedId=sqlite.prepare('SELECT message_id FROM ordinary_draft_public_messages WHERE trophy_battle_id=?').get(id).message_id;
    for(const p of [A,B,C]){
     await tab(p,'square').click();await state(p,'square');
     const message=chat(p).locator('article[data-message-id="'+publishedId+'"]');await message.waitFor({state:'visible',timeout:15000});
     assert.equal(await message.count(),1);assert.equal(await message.locator('.ordinaryTrophyResult').textContent(),'Победа');
     assert.equal(await message.locator('.ordinaryTrophyLine').count(),0);assert.equal(await message.locator('.ordinaryTrophyNotice').textContent(),'Подтверждённая сетевая история · кратко');
    }
    await reloadPhase(C,'public-trophy-reload');await chat(C).locator('article[data-message-id="'+publishedId+'"]').waitFor({state:'visible',timeout:15000});
    assert.equal(await chat(C).locator('article[data-message-id="'+publishedId+'"]').count(),1);assert.equal(publishedCount(),1);
    console.log(tree+' ORDINARY_NETWORK_PUBLIC_TROPHY_BROWSER_PASS');
   }
   // Integrated normal product privacy: the viewer's public history is not an
   // own dispute or private trophy. Leave and re-enter with a freshly issued
   // legitimate session for the same fictional citizen on the same device.
   if(await tab(C,'battles').getAttribute('aria-pressed')!=='true')await tab(C,'battles').click();await state(C,'battles');
   assert.equal(await C.locator('#ordinaryNetworkOwnBattles [data-battle-id="'+id+'"]').count(),0);
   if(await tab(A,'dm').getAttribute('aria-pressed')!=='true')await tab(A,'dm').click();await state(A,'dm');
   await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).click();
   await dm(A).locator('article[data-message-id="'+privateId+'"]').getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
   const scopedCounts=()=>({public:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages').get().n,private:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_private_messages').get().n,result:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n});
   const privacyCheckpoint=scopedCounts();
   // Bounded same-document disposal of two unsaved ordinary UI inputs.
   // A's existing private row is editable; no new message is needed.
   const unsentDraft='Фикстура R59: неотправленная личка',unsavedEdit='Фикстура R59: несохранённая правка';
   const revisionCheckpoint=()=>({operations:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation').get().n,revisions:sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_revision').get().n});
   const beforeUnsentRevision=revisionCheckpoint();
   const draftInput=dm(A).getByRole('textbox',{name:'Личное сетевое сообщение',exact:true});
   await draftInput.fill(unsentDraft);
   const draftEditRow=dm(A).locator('article[data-message-id="'+privateId+'"]');
   await draftEditRow.click({button:'right'});await draftEditRow.getByRole('button',{name:'Редактировать',exact:true}).click();
   const editInput=draftEditRow.getByRole('textbox',{name:'Изменить сообщение',exact:true});
   await editInput.fill(unsavedEdit);
   assert.equal(await draftInput.inputValue(),unsentDraft);assert.equal(await editInput.inputValue(),unsavedEdit);
   assert.equal(await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).getAttribute('aria-pressed'),'true');
   await tab(A,'square').click();await state(A,'square');
   await tab(A,'dm').click();await state(A,'dm');
   assert.equal(await draftInput.inputValue(),unsentDraft);assert.equal(await editInput.inputValue(),unsavedEdit);
   assert.deepEqual(scopedCounts(),privacyCheckpoint);assert.deepEqual(revisionCheckpoint(),beforeUnsentRevision);
   // R68: the same admitted device/session in another actual same-origin page.
   // No new key, profile, admission, session assignment or synthetic event.
   const otherTab=await A.context().newPage(),crossTabWrites=[];
   const observeWrite=r=>{if(new URL(r.url()).origin===origin&&new URL(r.url()).pathname.startsWith('/v1/')&&!['GET','HEAD'].includes(r.method()))crossTabWrites.push(r.method()+' '+new URL(r.url()).pathname);};
   A.on('request',observeWrite);otherTab.on('request',observeWrite);
   otherTab.on('pageerror',e=>{errors.push(tree+' cross-tab: '+e.message);});
   const crossTabMessage='Личка после правки',crossTabDraft='Фикстура R68: другая вкладка, не отправлено',crossTabEdit='Фикстура R68: другая вкладка, не сохранено';
   // Register the observing capture handler before any product scripts mount.
   await otherTab.addInitScript(()=>{window.addEventListener('asynchronia:social-session-changed',()=>window.__r68CrossTab?.captureBefore(),true);});
   await otherTab.goto(A.url(),{waitUntil:'domcontentloaded'});
   await tab(otherTab,'square').waitFor({state:'visible',timeout:15000});
   assert.deepEqual(await otherTab.evaluate(origin=>Game.SocialSession.getSession(origin),origin),await A.evaluate(origin=>Game.SocialSession.getSession(origin),origin));
   assert.deepEqual(await otherTab.evaluate(origin=>Game.SocialSession.getSession(origin),origin),{sessionId:'ordinary-browser-session-0'});
   if(await tab(otherTab,'dm').getAttribute('aria-pressed')!=='true')await tab(otherTab,'dm').click();await state(otherTab,'dm');
   await dm(otherTab).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:'Fictional Bravo',exact:true}).click();
   const otherRow=dm(otherTab).locator('article[data-message-id="'+privateId+'"]');
   await otherRow.getByText(crossTabMessage,{exact:true}).waitFor({state:'visible',timeout:15000});
   const otherDraft=dm(otherTab).getByRole('textbox',{name:'Личное сетевое сообщение',exact:true});
   await otherDraft.fill(crossTabDraft);
   await otherRow.click({button:'right'});await otherRow.getByRole('button',{name:'Редактировать',exact:true}).click();
   await otherRow.getByRole('textbox',{name:'Изменить сообщение',exact:true}).fill(crossTabEdit);
   // Observe the real event before and after the already mounted product
   // listener, synchronously in that event dispatch. Do not hold/fake reads.
   const otherUrl=otherTab.url(),otherNavigations=[];
   otherTab.on('framenavigated',frame=>{if(frame===otherTab.mainFrame())otherNavigations.push(frame.url());});
   await otherTab.evaluate(({privateId,crossTabMessage})=>{
    const panel=document.getElementById('ordinaryNetworkPrivateChat'),preview=document.getElementById('ordinaryNetworkPrivatePreview'),doc=document,started=performance.timeOrigin;
    const row=()=>panel.querySelector('article[data-message-id="'+privateId+'"]');
    const snapshot=()=>({row:row()?.textContent.includes(crossTabMessage)===true,preview:preview.querySelector('article[data-message-id="'+privateId+'"]')?.textContent.includes(crossTabMessage)===true,
     draft:panel.querySelector('input[aria-label="Личное сетевое сообщение"]')?.value,editor:panel.querySelector('[aria-label="Изменить сообщение"]')?.value??null,
     selected:panel.querySelector('#ordinaryNetworkPrivateContacts button[aria-pressed="true"]')?.textContent??null,
     disabled:panel.querySelector('input[aria-label="Личное сетевое сообщение"]')?.disabled===true,
     sendDisabled:panel.querySelector('button[type="submit"]')?.disabled===true,
     previewHidden:preview.hidden,previewChildren:preview.children.length,logChildren:panel.querySelector('#ordinaryNetworkPrivateChatLog')?.children.length,
     contacts:panel.querySelector('#ordinaryNetworkPrivateContacts')?.children.length,actions:panel.querySelectorAll('.ordinaryMessageActions').length});
    const eventType=Game.SocialSession.SESSION_EVENT;
    if(eventType!=='asynchronia:social-session-changed')throw Error('unexpected product session event');
    const record=window.__r68CrossTab={doc,panel,started,initial:snapshot(),before:[],after:[],snapshot,captureBefore:()=>record.before.push(snapshot())};
    window.addEventListener(eventType,()=>record.after.push(snapshot()));
   },{privateId,crossTabMessage});
   const otherInitial=await otherTab.evaluate(()=>window.__r68CrossTab.initial);
   assert.equal(otherInitial.row,true);assert.equal(otherInitial.preview,true);assert.equal(otherInitial.draft,crossTabDraft);assert.equal(otherInitial.editor,crossTabEdit);
   assert.equal(otherInitial.selected,'Fictional Bravo');assert.equal(otherInitial.disabled,false);assert.equal(otherInitial.sendDisabled,false);assert.equal(otherInitial.previewHidden,false);
   assert.ok(otherInitial.previewChildren>0&&otherInitial.logChildren>0&&otherInitial.contacts>0);
   const otherSavedRows=()=>sqlite.prepare('SELECT * FROM ordinary_draft_private_messages ORDER BY message_id').all();
   const otherSavedBefore=otherSavedRows();
   assert.deepEqual(scopedCounts(),privacyCheckpoint);assert.deepEqual(revisionCheckpoint(),beforeUnsentRevision);assert.deepEqual(crossTabWrites,[]);
   assert.deepEqual(await otherTab.evaluate(()=>window.__r68CrossTab.snapshot()),otherInitial);
   assert.deepEqual(await otherTab.evaluate(()=>({before:window.__r68CrossTab.before,after:window.__r68CrossTab.after})),{before:[],after:[]});
   browserPhase.set(A,'panels-clear-own-session');await A.evaluate(()=>Game.SocialSession.clearSession());
   await A.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChatLog')?.children.length===0&&document.getElementById('ordinaryNetworkPrivatePreview')?.hidden===true&&document.querySelector('#ordinaryNetworkPrivateChat input')?.disabled===true,null,{timeout:15000});
   assert.equal(await A.locator('article[data-message-id="'+privateId+'"],article[data-message-id="'+dmSticker+'"],article[data-message-id="'+movedId+'"]').count(),0);
   assert.equal(await A.locator('.ordinaryTrophy[data-trophy-id="'+id+'"]').count(),0);
   assert.equal(await draftInput.inputValue(),'');assert.equal(await draftInput.isDisabled(),true);
   assert.equal(await dm(A).getByRole('button',{name:'Заслать',exact:true}).isDisabled(),true);
   assert.equal(await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).count(),0);
   assert.equal(await A.locator('#ordinaryNetworkPrivateChat .ordinaryMessageActions').count(),0);
   assert.equal(await A.getByRole('textbox',{name:'Изменить сообщение',exact:true}).count(),0);
   assert.deepEqual(revisionCheckpoint(),beforeUnsentRevision);
   await otherTab.waitForFunction(()=>window.__r68CrossTab?.after.length===1,null,{timeout:15000});
   const crossTab=await otherTab.evaluate(()=>{const r=window.__r68CrossTab;return {before:r.before,after:r.after,sameDocument:r.doc===document&&r.panel===document.getElementById('ordinaryNetworkPrivateChat')&&r.started===performance.timeOrigin};});
   assert.equal(crossTab.sameDocument,true);assert.equal(otherTab.url(),otherUrl);assert.deepEqual(otherNavigations,[]);
   assert.deepEqual(crossTab.before,[otherInitial]);
   assert.deepEqual(crossTab.after,[{row:false,preview:false,draft:'',editor:null,selected:null,disabled:true,sendDisabled:true,previewHidden:true,previewChildren:0,logChildren:0,contacts:0,actions:0}]);
   assert.equal(await otherTab.evaluate(origin=>Game.SocialSession.getSession(origin),origin),null);
   assert.equal(await otherTab.locator('article[data-message-id="'+privateId+'"],article[data-message-id="'+dmSticker+'"],article[data-message-id="'+movedId+'"]').count(),0);
   assert.equal(await otherTab.getByText(crossTabMessage,{exact:true}).count(),0);
   assert.equal(await otherTab.evaluate(texts=>Array.from(document.querySelectorAll('input,textarea')).some(x=>texts.includes(x.value)),[crossTabDraft,crossTabEdit]),false);
   assert.deepEqual(otherSavedRows(),otherSavedBefore);assert.deepEqual(crossTabWrites,[]);
   assert.deepEqual(scopedCounts(),privacyCheckpoint);assert.deepEqual(revisionCheckpoint(),beforeUnsentRevision);
   A.off('request',observeWrite);await otherTab.close();
   console.log(tree+' ORDINARY_CROSS_TAB_PRIVATE_SESSION_DISPOSAL_BROWSER_PASS');
   await navigatePhase(A,'panels-signout-to-local',()=>A.getByRole('button',{name:'Вернуться в локальную игру'}).click());
   await A.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});await A.evaluate(()=>Game.UI.stopLoops());
   assert.equal(await A.locator('[data-network-tab]').count(),0);
   const renewedSession='ordinary-browser-renewed-alpha';
   sqlite.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,1,1,1,?,?,NULL)').run(renewedSession,a,'ordinary-browser-device-0',origin,clock,clock+900000);
   await A.evaluate(async ({renewedSession,origin})=>{await Game.SocialSession.setSession(renewedSession,origin);},{renewedSession,origin});
   await A.locator('#btnMenu').click();await navigatePhase(A,'panels-reenter-network',()=>A.getByRole('button',{name:'Сетевой режим',exact:true}).click());
   await tab(A,'square').waitFor({state:'visible',timeout:15000});await state(A,'square');
   await tab(A,'dm').click();await state(A,'dm');await dm(A).getByRole('button',{name:'Fictional Bravo',exact:true}).click();
   await dm(A).locator('article[data-message-id="'+privateId+'"]').getByText('Личка после правки',{exact:true}).waitFor({state:'visible',timeout:15000});
   assert.equal(await dm(A).locator('article[data-message-id="'+privateId+'"]').getAttribute('data-revision'),'2');
   await dm(A).locator('article[data-message-id="'+dmSticker+'"]').getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
   await dm(A).locator('article[data-message-id="'+movedId+'"]').getByText(moved,{exact:true}).waitFor({state:'visible',timeout:15000});
   await dm(A).getByRole('button',{name:'🏆 Трофеи',exact:true}).click();
   const restoredTrophy=dm(A).locator('.ordinaryTrophy[data-trophy-id="'+id+'"]');await restoredTrophy.waitFor({state:'visible',timeout:15000});assert.equal(await restoredTrophy.count(),1);
   await tab(A,'battles').click();await state(A,'battles');await A.locator('#ordinaryNetworkOwnBattles [data-battle-id="'+id+'"]').waitFor({state:'visible',timeout:15000});
   await reloadPhase(C,'panels-post-reentry-viewer');await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
   assert.equal(await C.locator('article[data-message-id="'+privateId+'"],article[data-message-id="'+dmSticker+'"],article[data-message-id="'+movedId+'"]').count(),0);
   assert.equal(await C.getByText('Личка после правки',{exact:true}).count(),0);
   assert.deepEqual(scopedCounts(),privacyCheckpoint);
   assert.deepEqual(revisionCheckpoint(),beforeUnsentRevision);
   // C remains its existing independently authenticated outsider. Do not
   // inject another actor's session into A's device or claim A→B reentry.
   assert.equal(await C.getByText(unsentDraft,{exact:true}).count(),0);
   assert.equal(await C.getByText(unsavedEdit,{exact:true}).count(),0);
   assert.equal(await C.evaluate(texts=>Array.from(document.querySelectorAll('input,textarea')).some(x=>texts.includes(x.value)),[unsentDraft,unsavedEdit]),false);
   console.log(tree+' ORDINARY_UNSENT_DRAFT_EDITOR_SESSION_DISPOSAL_BROWSER_PASS');
   console.log(tree+' ORDINARY_NETWORK_PRIVACY_SESSION_UI_BROWSER_PASS');
   // R72: an older, already loaded own public row through independent
   // message/revision cursor pages. Reuse A's real admitted browser session.
   const bulkBefore=sqlite.prepare('SELECT sequence,message_id FROM ordinary_draft_public_messages ORDER BY sequence').all();
   assert.ok(bulkBefore.length<49);const admittedBefore=sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_profile_admission').get().n;
   const bulk=await A.evaluate(async ()=>{
    const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
    const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId}),saved=[];
    try{
     for(let i=0;i<51;i++){
      const key='r72-public-page-'+String(i).padStart(3,'0'),text='Фикстура R72: строка '+String(i).padStart(3,'0');
      const ack=await api.sendOrdinaryPublicMessage(key,text);
      if(ack?.ok!==true||ack.clientOperationId!==key||ack.message?.content?.text!==text||typeof ack.message.messageId!=='string')throw Error('R72 seed ACK mismatch');
      saved.push({id:ack.message.messageId,text});
     }
     return saved;
    }finally{api.dispose();}
   });
   assert.equal(bulk.length,51);assert.equal(new Set(bulk.map(x=>x.id)).size,51);
   const bulkRows=()=>sqlite.prepare('SELECT sequence,message_id FROM ordinary_draft_public_messages ORDER BY sequence').all().map(x=>({...x}));
   const ordered=bulkRows();assert.equal(ordered.length,bulkBefore.length+51);
   assert.deepEqual(ordered.slice(bulkBefore.length).map(x=>x.message_id),bulk.map(x=>x.id));
   const orderedIds=ordered.map(x=>x.message_id),pageBoundary=ordered[49].sequence,lastSequence=ordered.at(-1).sequence;
   const oldRowId=bulk[0].id,neighborId=bulk[1].id,oldText=bulk[0].text,neighborText=bulk[1].text,editedText='Фикстура R72: исправленная ранняя строка';
   assert.ok(orderedIds.indexOf(oldRowId)<50&&orderedIds.indexOf(neighborId)<50);
   const publicLog=p=>p.locator('#ordinaryNetworkPublicChatLog'),bulkRow=(p,id)=>publicLog(p).locator('article[data-message-id="'+id+'"]');
   const assertOrder=async p=>assert.deepEqual(await publicLog(p).locator('article[data-message-id]').evaluateAll(rows=>rows.map(r=>r.dataset.messageId)),orderedIds);
   const isRead=(r,after)=>{const u=new URL(r.url());return r.status()===200&&r.request().method()==='GET'&&u.origin===origin&&u.pathname==='/v1/ordinary/public-messages'&&u.searchParams.get('after')===String(after)&&u.searchParams.has('revisionAfter');};
   const watchPages=p=>[p.waitForResponse(r=>isRead(r,0),{timeout:20000}),p.waitForResponse(r=>isRead(r,pageBoundary),{timeout:20000})];
   const checkPages=async(p,reads)=>{
    const [firstResponse,secondResponse]=await Promise.all(reads),first=await firstResponse.json(),second=await secondResponse.json();
    assert.equal(new URL(firstResponse.url()).searchParams.get('revisionAfter'),'0');
    assert.equal(first.messages.length,50);assert.equal(first.hasMore,true);assert.equal(first.nextAfter,pageBoundary);
    assert.equal(new URL(secondResponse.url()).searchParams.get('revisionAfter'),String(first.nextRevisionAfter));
    assert.deepEqual(first.messages.map(m=>m.messageId),orderedIds.slice(0,50));assert.deepEqual(second.messages.map(m=>m.messageId),orderedIds.slice(50));
    assert.equal(second.hasMore,false);assert.equal(second.nextAfter,lastSequence);assert.equal(second.hasMoreChanges,false);
    await bulkRow(p,bulk.at(-1).id).waitFor({state:'visible',timeout:20000});await assertOrder(p);
    return second.nextRevisionAfter;
   };
   const sameTab=await A.context().newPage();sameTab.on('pageerror',e=>errors.push(tree+' R72 same-profile: '+e.message));
   const aReads=watchPages(A),bReads=watchPages(sameTab);
   await reloadPhase(A,'public-pagination-initial-A');
   await sameTab.goto(A.url(),{waitUntil:'domcontentloaded'});
   const aCursor=await checkPages(A,aReads),bCursor=await checkPages(sameTab,bReads);assert.equal(aCursor,bCursor);
   assert.deepEqual(await sameTab.evaluate(origin=>Game.SocialSession.getSession(origin),origin),{sessionId:renewedSession});
   for(const p of [A,sameTab]){
    assert.equal(await bulkRow(p,oldRowId).locator('.txt').textContent(),oldText);
    assert.equal(await bulkRow(p,neighborId).locator('.txt').textContent(),neighborText);
    assert.equal(await bulkRow(p,oldRowId).getAttribute('data-revision'),'1');
   }
   const navigations=[],sameUrl=sameTab.url(),documentToken=await sameTab.evaluate(()=>{window.__r72Document=document;return performance.timeOrigin;});
   sameTab.on('framenavigated',f=>{if(f===sameTab.mainFrame())navigations.push(f.url());});
   const laterChange=(cursor,revision)=>sameTab.waitForResponse(async r=>{
    if(!isRead(r,lastSequence)||new URL(r.url()).searchParams.get('revisionAfter')!==String(cursor))return false;
    const body=await r.json();return body.changes.some(m=>m.messageId===oldRowId&&m.revision===revision);
   },{timeout:20000});
   const beforeRevisions=revisionCheckpoint();
   const change2=laterChange(bCursor,2),early=bulkRow(A,oldRowId);
   await early.click({button:'right'});await early.getByRole('button',{name:'Редактировать',exact:true}).click();
   await early.getByRole('textbox',{name:'Изменить сообщение',exact:true}).fill(editedText);await early.getByRole('button',{name:'Сохранить',exact:true}).click();
   const editPage=await (await change2).json();assert.deepEqual(editPage.messages,[]);assert.equal(editPage.nextAfter,lastSequence);assert.equal(editPage.nextRevisionAfter,bCursor+1);
   assert.equal(editPage.changes.length,1);assert.deepEqual([editPage.changes[0].messageId,editPage.changes[0].revision,editPage.changes[0].content.text],[oldRowId,2,editedText]);
   for(const p of [A,sameTab]){
    await bulkRow(p,oldRowId).getByText(editedText,{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await bulkRow(p,oldRowId).getAttribute('data-revision'),'2');
    assert.equal(await bulkRow(p,oldRowId).getByText(oldText,{exact:true}).count(),0);assert.equal(await bulkRow(p,neighborId).locator('.txt').textContent(),neighborText);await assertOrder(p);
   }
   const change3=laterChange(editPage.nextRevisionAfter,3);
   await early.click({button:'right'});await early.getByRole('button',{name:'Удалить',exact:true}).click();
   const deletePage=await (await change3).json();assert.deepEqual(deletePage.messages,[]);assert.equal(deletePage.nextAfter,lastSequence);assert.equal(deletePage.nextRevisionAfter,editPage.nextRevisionAfter+1);
   assert.equal(deletePage.changes.length,1);assert.deepEqual([deletePage.changes[0].messageId,deletePage.changes[0].revision,deletePage.changes[0].state],[oldRowId,3,'deleted']);
   const assertTombstone=async p=>{
    await bulkRow(p,oldRowId).getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});assert.equal(await bulkRow(p,oldRowId).getAttribute('data-revision'),'3');
    assert.equal(await bulkRow(p,oldRowId).getByText(oldText,{exact:true}).count(),0);assert.equal(await bulkRow(p,oldRowId).getByText(editedText,{exact:true}).count(),0);
    assert.equal(await bulkRow(p,neighborId).locator('.txt').textContent(),neighborText);assert.equal(await bulkRow(p,neighborId).getAttribute('data-revision'),'1');await assertOrder(p);
   };
   for(const p of [A,sameTab])await assertTombstone(p);
   const stable=await sameTab.waitForResponse(r=>isRead(r,lastSequence)&&new URL(r.url()).searchParams.get('revisionAfter')===String(deletePage.nextRevisionAfter),{timeout:20000});
   const stableBody=await stable.json();assert.deepEqual(stableBody.messages,[]);assert.deepEqual(stableBody.changes,[]);assert.equal(stableBody.nextAfter,lastSequence);assert.equal(stableBody.nextRevisionAfter,deletePage.nextRevisionAfter);
   await assertTombstone(sameTab);assert.deepEqual(navigations,[]);assert.equal(sameTab.url(),sameUrl);
   assert.equal(await sameTab.evaluate(token=>window.__r72Document===document&&performance.timeOrigin===token,documentToken),true);
   // Only now reload; persisted native state must reconstruct the same order.
   const reopenReads=watchPages(sameTab);await sameTab.reload({waitUntil:'domcontentloaded'});
   assert.equal(await checkPages(sameTab,reopenReads),deletePage.nextRevisionAfter);await assertTombstone(sameTab);
   assert.deepEqual(bulkRows(),ordered);assert.deepEqual(revisionCheckpoint(),{operations:beforeRevisions.operations+2,revisions:beforeRevisions.revisions+2});
   assert.deepEqual(sqlite.prepare('SELECT revision,action,text FROM ordinary_draft_message_revision WHERE message_id=? ORDER BY revision').all(oldRowId).map(x=>({...x})),[{revision:2,action:'edit',text:editedText},{revision:3,action:'delete',text:null}]);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_revision WHERE message_id=?').get(neighborId).n,0);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_profile_admission').get().n,admittedBefore);
   await sameTab.close();console.log(tree+' ORDINARY_PUBLIC_PAGINATION_REVISION_BROWSER_PASS');
   for(const [i,p] of pages.entries()){
    const local=localSaves[i];assert.equal(await p.evaluate(()=>document.getElementById('app').inert),true);
    const checkpoint=await p.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,local.key);
    assert.deepEqual(checkpoint.state,local.checkpoint.state);assert.deepEqual(checkpoint.economy,local.checkpoint.economy);
    await navigatePhase(p,'return-local',()=>p.getByRole('button',{name:'Вернуться в локальную игру'}).click());
    await p.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});await p.evaluate(()=>Game.UI.stopLoops());
    assert.equal(await p.locator('[data-network-tab]').count(),0);assert.equal(await p.evaluate(()=>Game.__S.me.name),local.name);
   }
   assert.deepEqual(errors,[]);console.log(tree+' ORDINARY_NETWORK_PANELS_BROWSER_PASS');console.log(tree+' ORDINARY_NETWORK_FULL_PANELS_CYCLE_BROWSER_PASS');if(desktop)console.log(tree+' ORDINARY_DESKTOP_FULL_PANELS_BROWSER_PASS');return;
  }
  if(equalRank!=='y'){
   for(const [page,personId] of [[A,a],[B,b]]){
    const select=page.locator('#ordinaryNetworkTerritorySelect');
    await select.waitFor({state:'visible',timeout:15000});
    await select.selectOption(rankZone);
    await page.getByText('Переход сохранён.',{exact:true}).waitFor({state:'visible',timeout:15000});
    assert.equal(sqlite.prepare('SELECT territory_id FROM ordinary_draft_profile_admission WHERE person_id=?').get(personId).territory_id,rankZone);
    if(page===A){
     await A.waitForFunction(()=>document.getElementById('ordinaryNetworkTerritorySelect')?.disabled===false,null,{timeout:15000});
     assert.equal(await A.locator('.sb-opponent option[value="'+b+'"]').count(),0);
    }
   }
   // A arrived first: the existing polling loop must discover B without reload.
   await A.waitForFunction(want=>Array.from(document.querySelectorAll('.sb-opponent option')).some(o=>o.value===want),b,{timeout:15000});
  }

  if(publicChatEnabled){
   const chat=page=>page.locator('#ordinaryNetworkPublicChat');
   const textA='Привет, <город>!',textB='И тебе привет!';
   const say=async(page,text)=>{
    const field=chat(page).getByRole('textbox',{name:'Сообщение в общий сетевой чат'});
    await field.waitFor({state:'visible',timeout:15000});await field.fill(text);
    await chat(page).getByRole('button',{name:'Заслать',exact:true}).click();
   };
   await say(A,textA);await chat(A).getByText(textA,{exact:true}).waitFor({state:'visible',timeout:15000});
   await chat(B).getByText(textA,{exact:true}).waitFor({state:'visible',timeout:15000});
   await say(B,textB);await chat(A).getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
   const ids=await chat(A).locator('article[data-message-id]').evaluateAll(rows=>rows.map(r=>r.dataset.messageId));
   assert.equal(ids.length,2);assert.equal(new Set(ids).size,2);
   assert.equal(await chat(A).locator('город').count(),0);
   for(const page of [A,B]){
    await page.reload({waitUntil:'domcontentloaded'});
    await chat(page).getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
    assert.deepEqual(await chat(page).locator('article[data-message-id]').evaluateAll(rows=>rows.map(r=>r.dataset.messageId)),ids);
    assert.ok((await chat(page).innerText()).includes('Fictional Alpha'));
    assert.ok((await chat(page).innerText()).includes('Fictional Bravo'));
   }
   assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_public_messages').get().n,2);
   console.log(tree+' ORDINARY_PUBLIC_CHAT_BROWSER_PASS');
   if(privateChatEnabled){
    const secret='Личный секрет Альфы и Браво';
    const dm=page=>page.locator('#ordinaryNetworkPrivateChat'),preview=page=>page.locator('#ordinaryNetworkPrivatePreview');
    await chat(C).getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
    await chat(A).getByRole('button',{name:'Личное сообщение: Fictional Bravo',exact:true}).click();
    const field=dm(A).getByRole('textbox',{name:'Личное сетевое сообщение'});
    await field.fill(secret);await dm(A).getByRole('button',{name:'Заслать',exact:true}).click();
    await dm(A).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
    await preview(B).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
    await dm(B).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:'Fictional Alpha',exact:true}).click();
    await dm(B).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
    const privateId=await dm(A).locator('article[data-message-id]').getAttribute('data-message-id');
    assert.ok(privateId);
    for(const page of [A,B]){
     assert.equal(await dm(page).locator('article[data-message-id]').getAttribute('data-message-id'),privateId);
     assert.equal(await preview(page).locator('article[data-message-id]').getAttribute('data-message-id'),privateId);
    }
    // Reload C as a fresh verified outsider and wait for its public history
    // and private poll to complete. No secret content or message ID appears.
    await C.reload({waitUntil:'domcontentloaded'});
    await chat(C).getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
    await dm(C).waitFor({state:'visible',timeout:15000});
    await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
    assert.equal(await C.getByText(secret,{exact:true}).count(),0);
    assert.equal(await C.locator('article[data-message-id="'+privateId+'"]').count(),0);
    for(const [page,peer] of [[A,'Fictional Bravo'],[B,'Fictional Alpha']]){
     await page.reload({waitUntil:'domcontentloaded'});
     await preview(page).getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
     await dm(page).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:peer,exact:true}).click();
     assert.equal(await dm(page).locator('article[data-message-id]').getAttribute('data-message-id'),privateId);
     assert.equal(await preview(page).locator('article[data-message-id]').getAttribute('data-message-id'),privateId);
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_private_messages').get().n,1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_public_messages').get().n,2);
    console.log(tree+' ORDINARY_PRIVATE_CHAT_BROWSER_PASS');
    if(revisionEnabled){
     const editedPublic="Общий текст изменён",editedPrivate="Личный текст исправлен";
     const row=(page,area,id)=>area(page).locator('article[data-message-id="'+id+'"]');
     // Native Chromium touch-input protocol, existing isolated mobile browser.
     // Emulated browser touch only, not a physical iPhone/Safari acceptance.
     const touchRevision=engine===chromium&&!desktop;
     async function openByTouch(page,message,original,id){
      const client=await page.context().newCDPSession(page);
      const actions=message.locator('.ordinaryMessageActions');
      const revision=await message.getAttribute('data-revision');
      await page.evaluate(id=>{
       const state={down:0,up:0,move:0,cancel:0,contextmenu:0};
       const observe=e=>{
        if(!e.isTrusted||e.target?.closest?.('article[data-message-id]')?.getAttribute('data-message-id')!==id)return;
        if(e.type==='contextmenu'){state.contextmenu++;return;}
        if(e.pointerType==='touch')state[e.type.slice(7)]++;
       };
       for(const type of ['pointerdown','pointerup','pointermove','pointercancel','contextmenu'])document.addEventListener(type,observe,true);
       window.__ordinaryRevisionTouchProbe={state,observe};
      },id);
      let pressed=false;
      const finish=async(type='touchEnd')=>{await client.send('Input.dispatchTouchEvent',{type,touchPoints:[]});pressed=false;};
      const press=async()=>{
       const target=message.getByText(original,{exact:true});await target.scrollIntoViewIfNeeded();
       const box=await target.boundingBox();assert.ok(box&&box.width>0&&box.height>0);
       const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2),view=page.viewportSize();
       assert.ok(view&&x>0&&x<view.width&&y>0&&y<view.height);
       const hit=await page.evaluate(({x,y,id})=>{const e=document.elementFromPoint(x,y);return e?.closest('article[data-message-id]')?.getAttribute('data-message-id')===id&&!e.closest('button,input,textarea,select,option');},{x,y,id});
       assert.equal(hit,true,'native touch must hit the own-message text');
       await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]});pressed=true;return {x,y,view};
      };
      try{
       assert.equal(await actions.count(),0);
       await press();await finish();await page.waitForTimeout(700);
       assert.equal(await actions.count(),0,'ordinary tap must not open message actions');
       const {x,y,view}=await press();const movedY=y+((y+48<view.height)?48:-48);
       await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:movedY,id:0}]});
       await page.waitForTimeout(700);assert.equal(await actions.count(),0,'gesture movement must cancel pending hold');
       await finish();await page.waitForTimeout(100);assert.equal(await actions.count(),0);
       await press();await page.waitForTimeout(650);
       await actions.getByRole('button',{name:'Редактировать',exact:true}).waitFor({state:'visible',timeout:2500});
       const opened=await actions.elementHandle();assert.ok(opened);await finish();await page.waitForTimeout(150);
       assert.equal(await actions.count(),1,'release must leave exactly one action menu');
       assert.equal(await opened.evaluate(el=>el.isConnected),true,'release must not replace or close the opened menu');
       assert.equal(await message.getByRole('textbox',{name:'Изменить сообщение',exact:true}).count(),0,'release must not choose an action');
       assert.equal(await message.getAttribute('data-revision'),revision,'release must not edit/delete the row');
       const events=await page.evaluate(()=>({...window.__ordinaryRevisionTouchProbe.state}));
       assert.ok(events.down>=3&&events.up>=2&&events.move+events.cancel>=1,'trusted touch pointer sequence must be observed');
      }finally{
       if(pressed)await finish('touchCancel').catch(()=>{});
       await client.detach();
       await page.evaluate(()=>{const p=window.__ordinaryRevisionTouchProbe;if(p){for(const type of ['pointerdown','pointerup','pointermove','pointercancel','contextmenu'])document.removeEventListener(type,p.observe,true);delete window.__ordinaryRevisionTouchProbe;}});
      }
     }
     async function editMessage(page,area,id,text,originalForTouch=null){
      const message=row(page,area,id),useTouch=touchRevision&&originalForTouch!==null;
      if(useTouch)await openByTouch(page,message,originalForTouch,id);else await message.click({button:'right'});
      const edit=message.getByRole('button',{name:'Редактировать',exact:true});
      if(useTouch)await edit.tap();else await edit.click();
      const field=message.getByRole('textbox',{name:'Изменить сообщение',exact:true});
      if(useTouch)assert.equal(await field.inputValue(),originalForTouch);
      await field.fill(text);
      const save=message.getByRole('button',{name:'Сохранить',exact:true});
      if(useTouch)await save.tap();else await save.click();
     }
     await editMessage(A,chat,ids[0],editedPublic,textA);
     for(const page of [A,B,C]){
      const message=row(page,chat,ids[0]);await message.getByText(editedPublic,{exact:true}).waitFor({state:'visible',timeout:15000});
      assert.equal(await message.getAttribute('data-revision'),'2');
     }
     if(touchRevision)console.log(tree+' ORDINARY_OWN_MESSAGE_EMULATED_CHROMIUM_TOUCH_REVISION_PASS');
     await row(B,chat,ids[0]).getByRole('button',{name:'Изменено',exact:true}).click();
     await row(B,chat,ids[0]).getByText('Исходное: '+textA,{exact:true}).waitFor({state:'visible',timeout:15000});
     await row(B,chat,ids[0]).getByRole('button',{name:'Закрыть',exact:true}).click();
     await editMessage(A,dm,privateId,editedPrivate);
     for(const page of [A,B]){
      await row(page,dm,privateId).getByText(editedPrivate,{exact:true}).waitFor({state:'visible',timeout:15000});
      await row(page,preview,privateId).getByText(editedPrivate,{exact:true}).waitFor({state:'visible',timeout:15000});
      assert.equal(await row(page,dm,privateId).getAttribute('data-revision'),'2');
     }
     await row(B,dm,privateId).getByRole('button',{name:'Изменено',exact:true}).click();
     await row(B,dm,privateId).getByText('Исходное: '+secret,{exact:true}).waitFor({state:'visible',timeout:15000});
     await row(B,dm,privateId).getByRole('button',{name:'Закрыть',exact:true}).click();
     await row(A,chat,ids[0]).click({button:'right'});
     await row(A,chat,ids[0]).getByRole('button',{name:'Удалить',exact:true}).click();
     for(const page of [A,B,C]){
      const message=row(page,chat,ids[0]);await message.getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
      assert.equal(await message.getAttribute('data-revision'),'3');assert.ok(!(await message.innerText()).includes(textA));
     }
     await C.reload({waitUntil:'domcontentloaded'});await chat(C).getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
     await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
     assert.equal(await C.getByText(editedPrivate,{exact:true}).count(),0);assert.equal(await C.locator('article[data-message-id="'+privateId+'"]').count(),0);
     await A.reload({waitUntil:'domcontentloaded'});await row(A,chat,ids[0]).getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
     await row(A,preview,privateId).getByText(editedPrivate,{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_revision').get().n,3);
     console.log(tree+' ORDINARY_MESSAGE_REVISION_BROWSER_PASS');
     if(moveEnabled){
      const movedText='Реплика для переноса в личку';
      await say(A,movedText);
      for(const page of [A,B,C])await chat(page).getByText(movedText,{exact:true}).waitFor({state:'visible',timeout:15000});
      const sourceId=await chat(A).locator('article').filter({hasText:movedText}).getAttribute('data-message-id');
      await row(A,chat,sourceId).click({button:'right'});
      await row(A,chat,sourceId).getByRole('button',{name:'Перенести в личку',exact:true}).click();
      assert.equal(await row(A,chat,sourceId).getByLabel('Получатель личного сообщения').inputValue(),'');
      assert.equal(await row(A,chat,sourceId).getByRole('button',{name:'Перенести',exact:true}).isDisabled(),true);
      await row(A,chat,sourceId).getByLabel('Получатель личного сообщения').selectOption({label:'Fictional Bravo'});
      await row(A,chat,sourceId).getByRole('button',{name:'Перенести',exact:true}).click();
      for(const page of [A,B,C]){
       await row(page,chat,sourceId).getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
       assert.equal(await row(page,chat,sourceId).getAttribute('data-revision'),'2');
      }
      const movedId=sqlite.prepare('SELECT private_message_id FROM ordinary_draft_message_move WHERE original_message_id=?').get(sourceId).private_message_id;
      assert.notEqual(movedId,sourceId);
      for(const page of [A,B])await row(page,preview,movedId).getByText(movedText,{exact:true}).waitFor({state:'visible',timeout:15000});
      assert.equal(await C.locator('article[data-message-id="'+movedId+'"]').count(),0);
      assert.equal(await C.getByText(movedText,{exact:true}).count(),0);
      for(const [page,peer] of [[A,'Fictional Bravo'],[B,'Fictional Alpha']]){
       if(page===A){
        const held=holdOnePublicRead();let timeout;
        try{
         await Promise.race([held.started,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('ordinary public reload poll was not observed')),10000);})]);
         await page.reload({waitUntil:'domcontentloaded'});
        }finally{clearTimeout(timeout);held.release();}
       }else await page.reload({waitUntil:'domcontentloaded'});
       await row(page,preview,movedId).getByText(movedText,{exact:true}).waitFor({state:'visible',timeout:15000});
       await dm(page).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:peer,exact:true}).click();
       await row(page,dm,movedId).getByText(movedText,{exact:true}).waitFor({state:'visible',timeout:15000});
      }
      await C.reload({waitUntil:'domcontentloaded'});
      await row(C,chat,sourceId).getByText('Сообщение удалено',{exact:true}).waitFor({state:'visible',timeout:15000});
      await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
      assert.equal(await C.locator('article[data-message-id="'+movedId+'"]').count(),0);
      assert.equal(await C.getByText(movedText,{exact:true}).count(),0);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_message_move').get().n,1);
      console.log(tree+' ORDINARY_MESSAGE_MOVE_BROWSER_PASS');
      console.log(tree+' ORDINARY_CHAT_PAGEHIDE_RELOAD_BROWSER_PASS');
      if(stickerEnabled){
       async function sendSticker(page,area,title){
        await area(page).getByRole('button',{name:'Стикеры',exact:true}).click();
        const picker=area(page).locator('.ordinary-network-sticker-picker');
        await picker.locator('article').filter({hasText:title}).getByRole('button',{name:'Отправить: '+title,exact:true}).click();
       }
       const publicAlt='Блик широко улыбается и показывает на собеседника, рядом выглядывает чёрный кот.';
       const privateAlt='Эхо уютно укрылась в капюшоне рядом с чёрным котом.';
       let heldPublicAck=null;
       if(engine===chromium){
        // Existing one public send, but hold the genuine successful ACK while
        // the player puts focus in the visible ordinary message composer.
        const endpoint=origin+'/v1/ordinary/public-messages';
        let resolveHeld,releaseHeld,routeError=false,interceptions=0;
        const acquired=new Promise(resolve=>{resolveHeld=resolve;});
        const release=new Promise(resolve=>{releaseHeld=resolve;});
        const routeFn=async route=>{
         try{
          const req=route.request();
          if(req.method()!=='POST'||req.url()!==endpoint){await route.continue();return;}
          const body=req.postDataJSON();
          if(body?.type!=='message.create'||body.content?.stickerId!=='046-0001'){await route.continue();return;}
          interceptions++;assert.equal(interceptions,1);
          const response=await route.fetch({maxRetries:0,maxRedirects:0});
          assert.equal(response.status(),200);assert.equal(response.url(),endpoint);
          const ack=await response.json();
          assert.equal(ack.ok,true);assert.equal(ack.clientOperationId,body.clientOperationId);
          assert.equal(ack.message?.content?.stickerId,'046-0001');
          const id=ack.message.messageId;
          assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_public_messages WHERE message_id=?').get(id).n,1);
          resolveHeld(id);await release;
          await route.fulfill({response});
         }catch{routeError=true;resolveHeld(null);await route.abort('failed').catch(()=>{});}
        };
        const opener=chat(A).getByRole('button',{name:'Стикеры',exact:true});
        const picker=chat(A).locator('.ordinary-network-sticker-picker');
        const search=picker.getByRole('searchbox',{name:'Поиск по стикерам'});
        const card=picker.locator('article').filter({hasText:'О, свои!'});
        const focus=async target=>assert.equal(await target.evaluate(el=>el.getRootNode().activeElement===el),true);
        const keyTo=async(key,target)=>{await A.keyboard.press(key);await focus(target);};
        const composer=chat(A).getByRole('textbox',{name:'Сообщение в общий сетевой чат'});
        let timer;
        await A.route(endpoint,routeFn);
        try{
         await A.bringToFront();assert.equal(await A.evaluate(()=>document.hidden),false);
         await opener.focus();await focus(opener);
         await A.keyboard.press('Enter');await keyTo('Tab',search);await A.keyboard.insertText('О, свои!');
         assert.equal(await picker.locator('article').count(),1);
         await keyTo('Tab',picker.getByRole('button',{name:'Все',exact:true}));
         await keyTo('Tab',picker.getByRole('button',{name:'Недавние',exact:true}));
         await keyTo('Tab',picker.getByRole('button',{name:'Избранные',exact:true}));
         await keyTo('Tab',card.getByRole('button',{name:'В избранное: О, свои!',exact:true}));
         await keyTo('Tab',card.getByRole('button',{name:'Отправить: О, свои!',exact:true}));
         await A.keyboard.press('Enter');
         try{heldPublicAck=await Promise.race([acquired,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('held sticker ACK unavailable')),10000)})]);}finally{clearTimeout(timer);}
         assert.ok(heldPublicAck);assert.equal(await opener.isEnabled(),false);
         await composer.click();await focus(composer);
         releaseHeld();
         await picker.waitFor({state:'hidden',timeout:15000});
         await A.waitForFunction(()=>{const b=document.querySelector('#ordinaryNetworkPublicChat form.chatInputRow button[aria-expanded]');return b&&!b.disabled&&b.getAttribute('aria-expanded')==='false';},null,{timeout:15000});
         await focus(composer);
         assert.equal(routeError,false);assert.equal(interceptions,1);
        }finally{releaseHeld();await A.unroute(endpoint,routeFn);}
       }else await sendSticker(A,chat,'О, свои!');
       for(const page of [A,B,C])await chat(page).locator("#ordinaryNetworkPublicChatLog").getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
       const pubSticker=sqlite.prepare("SELECT message_id FROM ordinary_draft_public_messages WHERE sticker_id='046-0001'").get().message_id;
       for(const page of [A,B,C])assert.equal(await row(page,chat,pubSticker).getByAltText(publicAlt,{exact:true}).count(),1);
       if(heldPublicAck){assert.equal(pubSticker,heldPublicAck);console.log(tree+' ORDINARY_STICKER_ACK_KEYBOARD_FOCUS_NOT_STOLEN_BROWSER_PASS');}
       const publicImage=row(B,chat,pubSticker).getByAltText(publicAlt,{exact:true});
       await publicImage.scrollIntoViewIfNeeded();
       await B.waitForFunction(id=>{const image=document.querySelector('#ordinaryNetworkPublicChat article[data-message-id="'+id+'"] img');return image?.complete&&image.naturalWidth>0;},pubSticker,{timeout:15000});
       // R266: exercise public lost-ACK recovery through the real UI and server.
       const publicLoss={sessionId:'ordinary-browser-session-0',sender:'ordinary-network-'+a,stickerId:'046-0001',attempts:[],intercepted:[],routeError:false};
       publicStickerAckLoss=publicLoss;
       const publicStickerRouteUrl=origin+'/v1/ordinary/public-messages';
       const losePublicStickerAck=async route=>{
        try{
         const request=route.request(),headers=await request.allHeaders(),body=request.postDataBuffer();
         if(request.method()!=='POST'||request.url()!==publicStickerRouteUrl||headers['session-id']!==publicLoss.sessionId||!body){await route.continue();return;}
         const op=JSON.parse(body.toString('utf8'));
         if(op.type!=='message.create'||op.content?.stickerId!==publicLoss.stickerId){await route.continue();return;}
         const envelope={url:request.url(),method:request.method(),body:body.toString('base64'),session:headers['session-id'],nonce:headers['signature-nonce'],signature:headers.signature,timestamp:headers['signature-timestamp']};
         assert.ok(envelope.nonce&&envelope.signature&&envelope.timestamp,'missing original public signed envelope');
         const i=publicLoss.intercepted.push(envelope)-1;
         if(i>=3){await route.continue();return;}
         // One real upstream commit per browser retry; discard only its ACK.
         const upstream=await route.fetch({maxRetries:0,maxRedirects:0});
         assert.equal(upstream.url(),publicStickerRouteUrl);assert.equal(upstream.status(),200);
         const ack=await upstream.json();
         assert.equal(publicLoss.attempts.length,i+1);
         const actual=publicLoss.attempts[i];
         assert.ok(JSON.stringify(actual.envelope)===JSON.stringify(envelope),'upstream did not preserve original public signed envelope');
         assert.deepEqual(actual.ack,ack);assert.ok(actual.saved&&actual.receipt&&actual.consumed===1);
         actual.drop=true;await route.abort('failed');
        }catch{
         publicLoss.routeError=true;
         await route.abort('failed').catch(()=>{});
        }
       };
       const publicPicker=chat(A).locator('.ordinary-network-sticker-picker');
       const retryPublicSticker=publicPicker.getByRole('button',{name:'Отправить: О, свои!',exact:true});
       const beforeLostAckProgress=await readOrdinaryProgressSnapshot(db);
       const priorStickerOperation=sqlite.prepare('SELECT client_operation_id FROM ordinary_draft_public_messages WHERE message_id=?').get(pubSticker).client_operation_id;
       const publicRowCount=operationId=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE author_actor_id=? AND client_operation_id=?').get(publicLoss.sender,operationId).n;
       const publicReceiptCount=operationId=>sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_message_operation WHERE author_actor_id=? AND client_operation_id=?').get(publicLoss.sender,operationId).n;
       try{
        await A.route(publicStickerRouteUrl,losePublicStickerAck);
        await sendSticker(A,chat,'О, свои!');
        await publicPicker.getByText('Не удалось отправить. Проверьте соединение.',{exact:true}).waitFor({state:'visible',timeout:20000});
        await chat(A).getByText('Не удалось подтвердить стикер.',{exact:true}).waitFor({state:'visible',timeout:15000});
        assert.equal(publicLoss.routeError,false);assert.equal(publicLoss.intercepted.length,3);assert.equal(publicLoss.attempts.length,3);
        assert.ok(publicLoss.attempts.every(x=>x.drop&&x.status===200&&x.signed&&x.consumed===1));
        assert.equal(new Set(publicLoss.attempts.map(x=>x.body)).size,1);
        assert.equal(new Set(publicLoss.attempts.map(x=>x.nonce)).size,3);
        assert.equal(new Set(publicLoss.attempts.map(x=>x.envelope.signature)).size,3);
        const first=publicLoss.attempts[0],op=JSON.parse(first.body),messageId=first.ack.message.messageId;
        assert.ok(first.ack.ok&&messageId);assert.equal(first.ack.clientOperationId,op.clientOperationId);
        assert.deepEqual(op,{type:'message.create',clientOperationId:op.clientOperationId,content:{stickerId:publicLoss.stickerId}});
        assert.notEqual(op.clientOperationId,priorStickerOperation);
        assert.deepEqual(first.saved,{message_id:messageId,author_actor_id:publicLoss.sender,sticker_id:publicLoss.stickerId,client_operation_id:op.clientOperationId});
        assert.deepEqual(first.receipt,{kind:'public.create',entity_id:messageId});
        for(const attempt of publicLoss.attempts){assert.deepEqual(attempt.ack,first.ack);assert.deepEqual(attempt.saved,first.saved);assert.deepEqual(attempt.receipt,first.receipt);}
        assert.equal(publicRowCount(op.clientOperationId),1);assert.equal(publicReceiptCount(op.clientOperationId),1);
        await retryPublicSticker.click();
        await publicPicker.waitFor({state:'hidden',timeout:15000});
        assert.equal(publicLoss.routeError,false);assert.equal(publicLoss.intercepted.length,4);assert.equal(publicLoss.attempts.length,4);
        const recovered=publicLoss.attempts[3];
        assert.ok(JSON.stringify(recovered.envelope)===JSON.stringify(publicLoss.intercepted[3]),'normal retry changed the public signed envelope');
        assert.equal(recovered.drop,false);assert.equal(recovered.status,200);assert.equal(recovered.signed,true);assert.equal(recovered.consumed,1);
        assert.equal(recovered.body,first.body);assert.equal(new Set(publicLoss.attempts.map(x=>x.nonce)).size,4);
        assert.equal(new Set(publicLoss.attempts.map(x=>x.envelope.signature)).size,4);
        assert.deepEqual(recovered.ack,first.ack);assert.deepEqual(recovered.saved,first.saved);assert.deepEqual(recovered.receipt,first.receipt);
        assert.equal(publicRowCount(op.clientOperationId),1);assert.equal(publicReceiptCount(op.clientOperationId),1);
        for(const page of [A,B,C]){
         const recoveredRow=row(page,chat,messageId);
         await recoveredRow.getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
         assert.equal(await recoveredRow.count(),1);assert.equal(await recoveredRow.getByAltText(publicAlt,{exact:true}).count(),1);
        }
        for(const page of [A,B,C]){
         await page.reload({waitUntil:'domcontentloaded'});
         const recoveredRow=row(page,chat,messageId);
         await recoveredRow.getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
         assert.equal(await recoveredRow.count(),1);assert.equal(await recoveredRow.getByAltText(publicAlt,{exact:true}).count(),1);
        }
        assert.equal(publicRowCount(op.clientOperationId),1);assert.equal(publicReceiptCount(op.clientOperationId),1);
        assert.deepEqual(await readOrdinaryProgressSnapshot(db),beforeLostAckProgress);
        console.log(tree+' ORDINARY_PUBLIC_STICKER_LOST_ACK_RECOVERY_BROWSER_PASS');
       }finally{publicStickerAckLoss=null;await A.unroute(publicStickerRouteUrl,losePublicStickerAck);}
       // Public recovery reloads dispose the previously selected DM contacts.
       // Restore them by the same ordinary controls before the unchanged DM send.
       for(const [page,peer] of [[A,'Fictional Bravo'],[B,'Fictional Alpha']]){
        const contact=dm(page).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:peer,exact:true});
        await contact.waitFor({state:'visible',timeout:15000});await contact.click();assert.equal(await contact.getAttribute('aria-pressed'),'true');
       }
       await sendSticker(A,dm,'Я в домике');
       for(const page of [A,B])await preview(page).getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
       const dmSticker=sqlite.prepare("SELECT message_id FROM ordinary_draft_private_messages WHERE sticker_id='046-0012'").get().message_id;
       for(const page of [A,B])assert.equal(await row(page,preview,dmSticker).getByAltText(privateAlt,{exact:true}).count(),1);
       const privateImage=row(B,preview,dmSticker).getByAltText(privateAlt,{exact:true});
       await privateImage.scrollIntoViewIfNeeded();
       await B.waitForFunction(id=>{const image=document.querySelector('#ordinaryNetworkPrivatePreview article[data-message-id="'+id+'"] img');return image?.complete&&image.naturalWidth>0&&image.naturalHeight>0;},dmSticker,{timeout:15000});
       assert.equal(await C.locator('article[data-message-id="'+dmSticker+'"]').count(),0);
       for(const [page,peer] of [[A,'Fictional Bravo'],[B,'Fictional Alpha']]){
        await page.reload({waitUntil:'domcontentloaded'});
        await row(page,chat,pubSticker).getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
        await row(page,preview,dmSticker).getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
        await dm(page).locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:peer,exact:true}).click();
        await row(page,dm,dmSticker).getByAltText(privateAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
       }
       await C.reload({waitUntil:'domcontentloaded'});await row(C,chat,pubSticker).getByAltText(publicAlt,{exact:true}).waitFor({state:'visible',timeout:15000});
       await C.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChat')?.dataset.historyReady==='true',null,{timeout:15000});
       assert.equal(await C.locator('article[data-message-id="'+dmSticker+'"]').count(),0);
       assert.equal(await C.locator("#ordinaryNetworkPublicChatLog,#ordinaryNetworkPrivatePreview,#ordinaryNetworkPrivateChatLog").getByAltText(privateAlt,{exact:true}).count(),0);
       assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ordinary_draft_public_messages WHERE sticker_id IS NOT NULL").get().n,2);
       assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM ordinary_draft_private_messages WHERE sticker_id IS NOT NULL").get().n,1);
       console.log(tree+' ORDINARY_NETWORK_STICKERS_BROWSER_PASS');
      }
     }
     // Separate wrong-row regression: two adjacent messages by the same owner.
     // Existing Chromium touch input, ordinary composer and revision path only.
     if(touchRevision){
      const original='Фикстура: первое соседнее сообщение',neighbor='Фикстура: второе соседнее сообщение',edited='Фикстура: первое сообщение изменено';
      const log=chat(A).locator('#ordinaryNetworkPublicChatLog');
      await say(A,original);await log.getByText(original,{exact:true}).waitFor({state:'visible',timeout:15000});
      await say(A,neighbor);await log.getByText(neighbor,{exact:true}).waitFor({state:'visible',timeout:15000});
      const selectedBefore=log.locator('article[data-message-id]').filter({has: A.getByText(original,{exact:true})});
      const neighborBefore=log.locator('article[data-message-id]').filter({has: A.getByText(neighbor,{exact:true})});
      assert.equal(await selectedBefore.count(),1);assert.equal(await neighborBefore.count(),1);
      const selectedId=await selectedBefore.getAttribute('data-message-id'),neighborId=await neighborBefore.getAttribute('data-message-id');
      assert.ok(selectedId&&neighborId&&selectedId!==neighborId);
      const assertAdjacent=async()=>{
       const ids=await log.locator('article[data-message-id]').evaluateAll(rows=>rows.map(r=>r.dataset.messageId));
       assert.equal(ids.filter(id=>id===selectedId).length,1);assert.equal(ids.filter(id=>id===neighborId).length,1);
       assert.equal(ids.indexOf(neighborId),ids.indexOf(selectedId)+1,'same-owner messages remain adjacent in order');
      };
      const assertPair=async(selectedText,selectedRevision)=>{
       const chosen=row(A,chat,selectedId),other=row(A,chat,neighborId);
       await chosen.getByText(selectedText,{exact:true}).waitFor({state:'visible',timeout:15000});
       await other.getByText(neighbor,{exact:true}).waitFor({state:'visible',timeout:15000});
       assert.equal(await chosen.count(),1);assert.equal(await other.count(),1);
       assert.equal(await chosen.getByText(selectedText,{exact:true}).count(),1);assert.equal(await other.getByText(neighbor,{exact:true}).count(),1);
       assert.equal(await chosen.getAttribute('data-revision'),selectedRevision);assert.equal(await other.getAttribute('data-revision'),'1');
       assert.equal(await other.getByText(edited,{exact:true}).count(),0);
       await assertAdjacent();
      };
      await assertPair(original,'1');
      await editMessage(A,chat,selectedId,edited,original);
      await assertPair(edited,'2');
      assert.equal(await row(A,chat,neighborId).locator('.ordinaryMessageActions').count(),0);
      await reloadPhase(A,'ordinary-adjacent-own-touch-history');
      await assertPair(edited,'2');
      console.log(tree+' ORDINARY_ADJACENT_OWN_MESSAGE_EMULATED_TOUCH_BROWSER_PASS');
     }
    }
    // Actual ordinary mention delivery, after all earlier fixed-count
    // public/private/revision/sticker scenarios. The @ prefix comes from B's
    // existing row, not from a retyped or replaced composer value.
    const mentionSource=chat(A).locator('article[data-message-id="'+ids[1]+'"]');
    await mentionSource.getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
    const publicField=chat(A).getByRole('textbox',{name:'Сообщение в общий сетевой чат'});
    assert.equal(await publicField.inputValue(),'');
    await mentionSource.getByRole('button',{name:'Упомянуть: Fictional Bravo',exact:true}).click();
    // Existing message contract validates trim() only for empty text and
    // otherwise preserves raw content, including the inserted trailing space.
    const prefix='@Fictional Bravo ',mentionText=prefix,mentionShown='@Fictional Bravo';
    assert.equal(await publicField.inputValue(),prefix);
    assert.equal(await publicField.evaluate(input=>document.activeElement===input),true);
    const mentionSend=chat(A).getByRole('button',{name:'Заслать',exact:true});
    assert.equal(await mentionSend.isEnabled(),true);
    const publicCount=()=>sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_public_messages').get().n;
    const beforeMention=publicCount();
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_public_messages WHERE text=?').get(mentionText).n,0);
    const oldB=sqlite.prepare('SELECT message_id,author_actor_id,text FROM ordinary_draft_public_messages WHERE message_id=?').get(ids[1]);
    await mentionSend.click(); // no input edit after the native @ click
    await chat(A).getByText(mentionShown,{exact:true}).waitFor({state:'visible',timeout:15000});
    await A.waitForFunction(()=>document.querySelector('#ordinaryNetworkPublicChat input')?.value==='',null,{timeout:15000});
    const storedMention=sqlite.prepare('SELECT message_id,author_actor_id,text FROM ordinary_draft_public_messages WHERE text=?').all(mentionText);
    assert.equal(storedMention.length,1);assert.equal(storedMention[0].author_actor_id,'ordinary-network-'+a);assert.equal(storedMention[0].text,mentionText);
    const mentionId=storedMention[0].message_id;assert.ok(mentionId);
    const visibleMention=async page=>{
     const message=chat(page).locator('article[data-message-id="'+mentionId+'"]');
     await message.getByText(mentionShown,{exact:true}).waitFor({state:'visible',timeout:15000});
     assert.equal(await message.count(),1);
     assert.equal(await message.locator('.txt').textContent(),mentionText);
     assert.equal(await message.locator('.meta strong.name').innerText(),'Fictional Alpha');
     assert.equal(await chat(page).getByText(mentionShown,{exact:true}).count(),1);
    };
    for(const page of [A,B,C])await visibleMention(page);
    for(const page of [A,B,C]){await reloadPhase(page,'ordinary-public-mention-history');await visibleMention(page);}
    assert.equal(publicCount(),beforeMention+1);
    assert.deepEqual(sqlite.prepare('SELECT message_id,author_actor_id,text FROM ordinary_draft_public_messages WHERE text=?').all(mentionText),storedMention);
    assert.deepEqual(sqlite.prepare('SELECT message_id,author_actor_id,text FROM ordinary_draft_public_messages WHERE message_id=?').get(ids[1]),oldB);
    for(const page of [A,B,C])await chat(page).locator('article[data-message-id="'+ids[1]+'"]').getByText(textB,{exact:true}).waitFor({state:'visible',timeout:15000});
    console.log(tree+' ORDINARY_PUBLIC_MENTION_DELIVERY_BROWSER_PASS');
   }
  }
  await A.locator('#socialBattlesRoot .sb-opponent').waitFor({state:'visible',timeout:15000});
  await A.locator('.sb-opponent').selectOption(b);
  await A.getByRole('button',{name:'Вызвать',exact:true}).click();
  await A.locator('.sb-card .sb-commit').waitFor({state:'visible',timeout:15000});
  const cardA=A.locator('.sb-card').first();
  const id=await cardA.getAttribute('data-battle-id');assert.ok(id);
  if(equalRank!=='y'){
   assert.equal(sqlite.prepare('SELECT territory_id FROM ordinary_draft_battle_scope WHERE battle_id=?').get(id).territory_id,rankZone);
  }

  // Choose legitimate tactics and edit through the real contenteditable plate.
  await cardA.getByLabel('Тип атаки',{exact:true}).selectOption('N');
  await cardA.getByLabel('Тип защиты',{exact:true}).selectOption('C');
  const line='Я готов обсудить факты и ответить за свои слова.';
  if(!mixed&&!noVote){const plate=cardA.getByRole('textbox',{name:'Реплика, нажми чтобы изменить'}).first();
  await plate.click();await plate.fill(line);await plate.press('Enter');}
  await cardA.getByRole('button',{name:'Готово',exact:true}).click();
  await A.waitForFunction(id=>window.Game?.SocialBattles?.controller?.state?.views?.get(id)?.selfCommitted===true,id,{timeout:15000});
  if(mixed){
   const hidden=await C.evaluate(async id=>{
    const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
    const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
    try{return {listing:await api.listPublicBattles(),card:await api.getBattle(id)};}
    catch(error){return {denied:error.status};}finally{api.dispose();}
   },id);
   assert.equal(hidden.denied,404);
   assert.equal(await C.locator('#socialSpectatorRoot .sp-dialogue').count(),0);
  }
  await B.reload({waitUntil:'domcontentloaded'});
  const cardB=B.locator('.sb-card[data-battle-id="'+id+'"]');await cardB.waitFor({state:'visible',timeout:15000});
  if(explicit){
   const ownLink=B.locator('#ordinaryNetworkOwnBattles [data-battle-id="'+id+'"]');
   await ownLink.getByRole('button',{name:'Показать в чате',exact:true}).waitFor({state:'visible',timeout:15000});
   await B.locator('.sb-ordinary-links .sb-awaiting').filter({hasText:/^Ваш ход: 1$/}).waitFor({state:'visible',timeout:15000});
   await ownLink.getByRole('button',{name:'Показать в чате',exact:true}).click();
   if(C)assert.equal(await C.locator('#ordinaryNetworkOwnBattles [data-battle-id="'+id+'"]').count(),0);
  }else if(!await cardB.locator('.sb-body').count())await cardB.locator('.sb-card-head').click();
  await cardB.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
  assert.ok(!(await cardB.innerText()).includes(line));
  await cardB.getByLabel('Тип атаки',{exact:true}).selectOption('T');
  await cardB.getByLabel('Тип защиты',{exact:true}).selectOption(mixed?'S':'C');
  await cardB.getByRole('button',{name:'Готово',exact:true}).click();
  await B.waitForFunction(id=>window.Game?.SocialBattles?.controller?.state?.views?.get(id)?.revealed===true,id,{timeout:15000});
  if(explicit){
   await B.locator('.sb-ordinary-links .sb-awaiting').filter({hasText:/^Ваш ход: 0$/}).waitFor({state:'visible',timeout:15000});
   assert.equal(await B.locator('#socialBattlesRoot .sb-card[data-battle-id="'+id+'"]').count(),1);
   console.log(tree+' ORDINARY_OWN_BATTLE_NAVIGATION_BROWSER_PASS');
  }
  if(noVote){
   clock=Math.max(clock+1000,Date.now()+1);await worker.scheduled({},env);await worker.scheduled({},env);
   const stored=JSON.parse(sqlite.prepare('SELECT state_json FROM gameplay_battles WHERE battle_id=?').get(id).state_json);
   assert.equal(stored.phase,'final');assert.equal(stored.recognizedOutcome,'A_WIN');assert.equal(stored.socialVoteTrigger,'NONE');
   assert.equal(stored.mechanicalOutcome,'A_WIN');assert.equal(stored.socialOutcome,'NONE');
   assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM gameplay_social_votes WHERE battle_id=?').get(id).n,0);
   assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_result WHERE battle_id=?').get(id).n,1);
   const saved=await readOrdinaryProgressSnapshot(db),history=createOrdinaryEventHistoryDraft(db);
   assert.equal(saved.snapshot.settled.length,1);
   const events=await history(a);assert.equal(events.length,1);assert.deepEqual(events,await history(b));
   assert.equal(events[0].voteId,null);assert.equal(events[0].recognizedOutcome,'A_WIN');assert.equal(events[0].provenance,'native-final-event');
   for(const [page,expected] of [[A,12],[B,8]]){
    await page.reload({waitUntil:'domcontentloaded'});
    const card=page.locator('.sb-card[data-battle-id="'+id+'"]');await card.waitFor({state:'visible',timeout:15000});
    if(!await card.locator('.sb-body').count())await card.locator('.sb-card-head').click();
    await card.locator('.sb-recognized-outcome').waitFor({state:'visible',timeout:15000});
    assert.match(await card.locator('.sb-recognized-outcome').innerText(),/Fictional Alpha/);
    assert.equal(await card.locator('.sb-dialogue .sb-plate').count(),4);
    const copy=card.locator('.sb-approved-copy');assert.deepEqual(await copy.allTextContents(),['Победитель боя: Fictional Alpha.','Итог боя стал официальным итогом.']);
    for(const node of await copy.all())assert.equal(await node.isVisible(),true);
    await page.waitForFunction(want=>window.Game?.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress?.points===want,expected,{timeout:15000});
    await page.waitForFunction(want=>document.getElementById('mePoints')?.textContent===String(want),expected,{timeout:15000});
   }
   await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
   console.log(tree+' ORDINARY_NO_VOTE_FINAL_BROWSER_PASS');
   console.log(tree+' ORDINARY_APPROVED_RESULT_COPY_BROWSER_PASS DIRECT_BOTH_PARTICIPANTS');
   if(pairCooldownBrowser){
    const receipt=sqlite.prepare('SELECT created_at_ms FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').get(id);assert.ok(receipt);
    const boundary=receipt.created_at_ms+180000;assert.ok(clock<boundary);
    // Actual server clock remains below the agreed three-minute boundary.
    // Wait for the normal signed directory response, not a manual reload.
    clock=boundary-1;await A.bringToFront();
    const playersRead=A.waitForResponse(r=>new URL(r.url()).pathname==='/v1/players'&&r.status()===200,{timeout:20000});
    const beforeDirectory=await (await playersRead).json();assert.ok(!beforeDirectory.players.some(p=>p.actorId===b));
    await A.locator('.sb-cooldown-hint').waitFor({state:'visible',timeout:15000});
    assert.match(await A.locator('.sb-cooldown-hint').innerText(),/3 минуты/);assert.equal(await A.locator('.sb-opponent option[value="'+b+'"]').count(),0);
    assert.equal(await A.locator('.sb-challenge-btn').isEnabled(),false);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_chat_battle_creates').get().n,1);
    clock=boundary;
    await A.locator('.sb-opponent option[value="'+b+'"]').waitFor({state:'attached',timeout:20000});
    assert.equal(await A.locator('.sb-cooldown-hint').count(),0);
    await A.locator('.sb-opponent').selectOption(b);await A.getByRole('button',{name:'Вызвать',exact:true}).click();
    const nextCard=A.locator('.sb-card:not([data-battle-id="'+id+'"])');await nextCard.waitFor({state:'visible',timeout:15000});
    const nextId=await nextCard.getAttribute('data-battle-id');assert.notEqual(nextId,id);
    const next=sqlite.prepare('SELECT actor_id,opponent_id,created_at_ms FROM ordinary_draft_chat_battle_creates WHERE battle_id=?').get(nextId);
    assert.deepEqual({...next},{actor_id:a,opponent_id:b,created_at_ms:boundary});
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result').get().n,1);
    console.log(tree+' ORDINARY_HUMAN_PAIR_COOLDOWN_UI_BROWSER_PASS');
   }
  }else{
  const vote=sqlite.prepare('SELECT d.deadline_at_ms,v.trigger_reason FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').get(id);
  assert.equal(vote.trigger_reason,mixed?'DRAW':'AUTHORED_TEXT');
  if(mixed){
   await C.reload({waitUntil:'domcontentloaded'});
   const viewer=C.locator('#ordinaryNetworkBattleMount #socialSpectatorRoot .sp-card[data-battle-id="'+id+'"]');
   const item=C.locator('#ordinaryNetworkBattleMount #socialSpectatorRoot .sp-item[data-battle-id="'+id+'"]');
   await item.waitFor({state:'visible',timeout:15000});
   assert.match(await item.innerText(),/Fictional Alpha и Fictional Bravo/);
   assert.equal(await viewer.count(),0);
   const voteId=sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id;
   const event=C.locator('#ordinaryNetworkEvents [data-vote-id="'+voteId+'"]');
   await event.getByRole('button',{name:'Показать в чате',exact:true}).waitFor({state:'visible',timeout:15000});
   await event.getByRole('button',{name:'Показать в чате',exact:true}).click();
   await viewer.waitFor({state:'visible',timeout:15000});
   assert.equal(await viewer.getAttribute('data-vote-id'),voteId);
   await C.waitForFunction(id=>document.activeElement?.dataset.forBattleId===id,id,{timeout:15000});
   const four=sqlite.prepare('SELECT side,attack_text,defense_text FROM gameplay_battle_text_commits WHERE battle_id=? ORDER BY side').all(id);
   assert.equal(four.length,2);
   assert.deepEqual(await viewer.locator('.sp-dialogue .sp-plate').allTextContents(),[four[0].attack_text,four[1].defense_text,four[1].attack_text,four[0].defense_text]);
   assert.equal(await viewer.locator('input,textarea,[contenteditable=true]').count(),0);
   // Current signed open-view projection supplies dialogue but no mechanical outcome.
   assert.equal(await viewer.locator('.sp-approved-copy').count(),0);
   console.log(tree+' ORDINARY_APPROVED_RESULT_COPY_BROWSER_PASS SPECTATOR_NO_UNCONFIRMED_COPY');
   console.log(tree+' ORDINARY_REVEALED_SPECTATOR_DIALOGUE_BROWSER_PASS');
   assert.match(await viewer.locator('.sp-names').innerText(),/Fictional Alpha и Fictional Bravo/);
   const voteButton=viewer.locator('.sp-vote-button[data-vote-choice="B"]');
   await voteButton.waitFor({state:'visible',timeout:15000});await voteButton.click();
   await C.waitForFunction(want=>{const p=window.Game?.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress;return p?.points===9&&p?.rep===want.rep&&p?.influence===want.influence;},repeatVoter?{rep:0,influence:1}:{rep:1,influence:0},{timeout:15000});
   await C.waitForFunction(rep=>/^9$/.test(document.getElementById('mePoints')?.textContent)&&document.getElementById('meRep')?.textContent===String(rep),repeatVoter?0:1,{timeout:15000});
   const actual=sqlite.prepare('SELECT person_id,choice FROM gameplay_social_ballots WHERE vote_id=(SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?)').all(id);
   assert.deepEqual(actual.map(x=>({...x})),[{person_id:c,choice:'B'}]);
  }
  clock=vote.deadline_at_ms+1;await worker.scheduled({},env);await worker.scheduled({},env);
  const saved=await readOrdinaryProgressSnapshot(db);assert.equal(saved.snapshot.settled.length,1);
  const history=createOrdinaryEventHistoryDraft(db);
  const ownHistory=await history(a);
  assert.equal(ownHistory.length,1);assert.deepEqual(await history(b),ownHistory);
  const event=ownHistory[0];
  assert.equal(event.battleId,id);assert.equal(event.eventId,'ordinary-result:'+id);assert.equal(event.territoryId,rankZone);
  assert.deepEqual(event.participants,{A:'Fictional Alpha',B:'Fictional Bravo'});assert.equal(event.recognizedOutcome,'B_WIN');
  assert.equal(event.provenance,'native-vote-recognition');assert.ok(Number.isSafeInteger(event.completedAt));
  assert.equal(event.voteId,sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id);
  assert.equal(Object.keys(event).some(key=>['selections','resolution','committedTexts','personId','text'].includes(key)),false);
  assert.deepEqual(await history(c),mixed?ownHistory:[]);
  if(C&&!mixed){
   await C.reload({waitUntil:'domcontentloaded'});
   await C.locator('#ordinaryNetworkEvents').waitFor({state:'attached',timeout:15000});
   const readParticipant=page=>page.evaluate(async id=>{
    const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
    const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
    try{return await api.getBattle(id);}finally{api.dispose();}
   },id);
   const [detailA,detailB]=await Promise.all([readParticipant(A),readParticipant(B)]);
   const summary=view=>({battleId:view.battleId,phase:view.phase,recognizedOutcome:view.recognizedOutcome});
   assert.deepEqual(summary(detailA),{battleId:id,phase:'final',recognizedOutcome:event.recognizedOutcome});
   assert.deepEqual(summary(detailB),summary(detailA));
   assert.ok(detailA.committedTexts&&detailB.committedTexts);
   assert.deepEqual(detailA.committedTexts,detailB.committedTexts);
   const outsider=await C.evaluate(async id=>{
    const cfg=Game.SocialConfig.ordinaryDraftConfig(),session=await Game.SocialSession.getSession(cfg.apiOrigin);
    const api=Game.SocialApi.create({apiOrigin:cfg.apiOrigin,sessionId:session.sessionId});
    try{
     const path='/v1/battles/'+id,headers=await Game.SocialSession.signRequest({method:'GET',path,sessionId:session.sessionId});
     const response=await fetch(path,{method:'GET',headers});
     return {detailStatus:response.status,detail:await response.json(),own:await api.listBattles(),publicList:await api.listPublicBattles()};
    }finally{api.dispose();}
   },id);
   assert.equal(outsider.detailStatus,404);
   assert.deepEqual(outsider.detail,{error:'NOT_FOUND'});
   assert.equal(outsider.own.battles.some(row=>row.battleId===id),false);
   assert.equal(outsider.publicList.battles.some(row=>row.battleId===id),false);
   assert.ok(!outsider.publicList.chatResult||outsider.publicList.chatResult.battleId!==id);
   assert.deepEqual(outsider.publicList.ordinaryHistory,[]);
   assert.equal(await C.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]').count(),0);
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
   console.log(tree+' ORDINARY_SETTLED_OUTSIDER_PROJECTION_BROWSER_PASS');
  }
  await worker.scheduled({},env);assert.deepEqual(await history(a),ownHistory);
  if(mixed)console.log(tree+' ORDINARY_TERMINAL_EVENT_HISTORY_PASS');
  if(mixed){
   const memory=createOrdinaryNpcWitnessHistoryDraft(db);
   const readFact=staging?.readOwnNpcWitnessFact;
   const actualJudges=sqlite.prepare('SELECT ordinary_npc_id,choice FROM gameplay_social_npc_ballots WHERE vote_id=?').all(event.voteId);
   for(const row of actualJudges)assert.deepEqual(await memory(row.ordinary_npc_id),[{...event,witnessedChoice:row.choice}]);
   const absent=roster.find(p=>p.role==='crowd'&&!actualJudges.some(j=>j.ordinary_npc_id===p.id));assert.ok(absent);
   assert.deepEqual(await memory(absent.id),[]);assert.deepEqual(await memory('npc_unrecognized_fixture'),[]);
   if(readFact){
    for(const row of actualJudges){
     const fact=await readFact(row.ordinary_npc_id);
     assert.deepEqual(fact,{eventId:event.eventId,messageId:event.eventId+':witness-reaction:'+row.ordinary_npc_id,
      speakerId:row.ordinary_npc_id,completedAt:event.completedAt,
      statement:'мой голос был за @'+event.participants[row.choice]+', итог — победа @Fictional Bravo'});
     assert.deepEqual(await readFact(row.ordinary_npc_id),fact);
    }
    assert.equal(await readFact(absent.id),null);
    assert.equal(await readFact('npc_unrecognized_fixture'),null);
    assert.equal((await staging.fetch(new Request(origin+'/v1/ordinary/npc-memory'))).status,404);
    assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
    console.log(tree+' ORDINARY_NPC_WITNESS_FACT_PASS');
   }
   await worker.scheduled({},env);
   for(const row of actualJudges)assert.deepEqual(await memory(row.ordinary_npc_id),[{...event,witnessedChoice:row.choice}]);
   console.log(tree+' ORDINARY_DIRECT_NPC_WITNESS_HISTORY_PASS');
  }
  const result=sqlite.prepare('SELECT d.final_choice,d.count_b FROM gameplay_social_vote_deadlines d JOIN gameplay_social_votes v ON v.vote_id=d.vote_id WHERE v.battle_id=?').get(id);
  assert.equal(result.final_choice,'B');assert.ok(result.count_b>=4&&result.count_b<=5);
  const expectedA=6+Math.floor((7-result.count_b)/2)-(continuousBrowser?1:0),expectedB=14+Math.ceil((7-result.count_b)/2);
  for(const [page,side,expected] of [[A,'A',expectedA],[B,'B',expectedB]]){
   browserPhase.set(page,'final-reload');
   await page.reload({waitUntil:'domcontentloaded'});
   const card=page.locator('.sb-card[data-battle-id="'+id+'"]');await card.waitFor({state:'visible',timeout:15000});
   if(!await card.locator('.sb-body').count())await card.locator('.sb-card-head').click();
   await card.locator('.sb-recognized-outcome').waitFor({state:'visible',timeout:15000});
   assert.match(await card.locator('.sb-recognized-outcome').innerText(),/Fictional Bravo/);
   if(!mixed)assert.ok((await card.innerText()).includes(line));assert.equal(await card.locator('.sb-dialogue .sb-plate').count(),4);
   await page.waitForFunction(expected=>window.Game?.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress?.points===expected,expected,{timeout:15000});
   await page.waitForFunction(expected=>{
    const e=document.getElementById('mePoints');
    return !!e&&new RegExp('(^|\\D)'+expected+'(\\D|$)').test(e.innerText);
   },expected,{timeout:15000});
   assert.match(await page.locator('#mePoints').innerText(),new RegExp('(^|\\D)'+expected+'(\\D|$)'));
  }
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_capabilities WHERE battle_id=?').get(id).n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM gameplay_battle_text_commits WHERE battle_id=? AND signed_session_id IS NOT NULL').get(id).n,2);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM gameplay_social_npc_ballots WHERE vote_id=(SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?)').get(id).n,mixed?6:7);
  if(mixed){
   await C.reload({waitUntil:'domcontentloaded'});
   const resultCard=C.locator('#ordinaryNetworkBattleMount #socialSpectatorRoot .sp-recognized');
   await resultCard.waitFor({state:'visible',timeout:15000});
   assert.match(await resultCard.innerText(),new RegExp('Fictional Bravo.*'+result.count_b+':'+(7-result.count_b)));
   const finalVoteId=sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id;
   const finalEvent=C.locator('#ordinaryNetworkEvents [data-vote-id="'+finalVoteId+'"]');
   await finalEvent.waitFor({state:'visible',timeout:15000});
   assert.match(await finalEvent.innerText(),/Fictional Bravo/);
   assert.equal(await finalEvent.getByRole('button').count(),0);
   assert.equal(await finalEvent.getAttribute('data-event-id'),'ordinary-result:'+id);
   assert.match(await finalEvent.innerText(),/Лягушатник/);
   assert.equal(await C.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]').count(),1);
   console.log(tree+' ORDINARY_NETWORK_VOTE_EVENTS_BROWSER_PASS');
   await C.waitForFunction(want=>{const p=window.Game?.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress;return p?.points===10&&p?.rep===want.rep&&p?.influence===want.influence;},repeatVoter?{rep:2,influence:1}:{rep:3,influence:0},{timeout:15000});
   await C.waitForFunction(rep=>/^10$/.test(document.getElementById('mePoints')?.textContent)&&document.getElementById('meRep')?.textContent===String(rep),repeatVoter?2:3,{timeout:15000});
   assert.deepEqual(await readOrdinaryProgressSnapshot(db),saved);
   console.log(tree+' ORDINARY_MIXED_VIEWER_BROWSER_PASS');
   if(repeatVoter){
    const previousVote=sqlite.prepare('SELECT vote_id FROM gameplay_social_votes WHERE battle_id=?').get(id).vote_id;
    const firstReceipt=sqlite.prepare('SELECT plan_version,after_rep,after_influence FROM ordinary_draft_viewer_vote_charge WHERE vote_id=?').get(previousVote);
    assert.deepEqual({...firstReceipt},{plan_version:'rep-v1',after_rep:0,after_influence:1});
    await A.locator('.sb-opponent').waitFor({state:'visible',timeout:15000});await A.locator('.sb-opponent').selectOption(b);
    await A.getByRole('button',{name:'Вызвать',exact:true}).click();
    const newCard=A.locator('.sb-card:not([data-battle-id="'+id+'"])');
    await newCard.waitFor({state:'visible',timeout:15000});const nextId=await newCard.getAttribute('data-battle-id');assert.notEqual(nextId,id);
    if(!await newCard.locator('.sb-body').count())await newCard.locator('.sb-card-head').click();
    await newCard.getByLabel('Тип атаки',{exact:true}).selectOption('N');await newCard.getByLabel('Тип защиты',{exact:true}).selectOption('C');
    await newCard.getByRole('button',{name:'Готово',exact:true}).click();
    await A.waitForFunction(id=>Game.SocialBattles?.controller?.state?.views?.get(id)?.selfCommitted===true,nextId,{timeout:15000});
    await B.reload({waitUntil:'domcontentloaded'});
    const nextCardB=B.locator('.sb-card[data-battle-id="'+nextId+'"]');
    await nextCardB.waitFor({state:'visible',timeout:15000});if(!await nextCardB.locator('.sb-body').count())await nextCardB.locator('.sb-card-head').click();
    await nextCardB.getByLabel('Тип атаки',{exact:true}).selectOption('T');await nextCardB.getByLabel('Тип защиты',{exact:true}).selectOption('S');
    await nextCardB.getByRole('button',{name:'Готово',exact:true}).click();
    await B.waitForFunction(id=>Game.SocialBattles?.controller?.state?.views?.get(id)?.revealed===true,nextId,{timeout:15000});
    const nextVote=sqlite.prepare('SELECT d.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').get(nextId);
    await C.reload({waitUntil:'domcontentloaded'});
    await C.locator('#ordinaryNetworkEvents [data-vote-id="'+nextVote.vote_id+'"]').getByRole('button',{name:'Показать в чате',exact:true}).click({timeout:15000});
    const nextViewer=C.locator('#socialSpectatorRoot .sp-card[data-battle-id="'+nextId+'"]');
    await nextViewer.locator('.sp-vote-button[data-vote-choice="B"]').click({timeout:15000});
    await C.waitForFunction(()=>{const p=Game.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress;return p?.points===9&&p?.rep===3&&p?.influence===1;},null,{timeout:15000});
    clock=nextVote.deadline_at_ms+1;await worker.scheduled({},env);await worker.scheduled({},env);
    const nextFinal=sqlite.prepare('SELECT final_choice FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(nextVote.vote_id);
    const expected=nextFinal.final_choice==='B'?{points:10,rep:5}:{points:9,rep:1};
    await C.reload({waitUntil:'domcontentloaded'});
    await C.waitForFunction(want=>{const p=Game.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress;return p?.points===want.points&&p?.rep===want.rep&&p?.influence===1;},expected,{timeout:15000});
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM ordinary_draft_viewer_vote_charge WHERE person_id=?').get(c).n,2);
    const previousEvent=C.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+id+'"]');
    const newEvent=C.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+nextId+'"]');
    await previousEvent.waitFor({state:'visible',timeout:15000});await newEvent.waitFor({state:'visible',timeout:15000});
    assert.equal(await previousEvent.count(),1);assert.equal(await newEvent.count(),1);
    assert.equal(await previousEvent.getByRole('button').count(),0);assert.equal(await newEvent.getByRole('button').count(),0);
    console.log(tree+' ORDINARY_AUTHORIZED_HISTORY_UI_BROWSER_PASS');
    const repeatSaved=await readOrdinaryProgressSnapshot(db);assert.equal(repeatSaved.snapshot.settled.length,2);await worker.scheduled({},env);assert.deepEqual(await readOrdinaryProgressSnapshot(db),repeatSaved);
    console.log(tree+' ORDINARY_REPEAT_VIEWER_BROWSER_PASS');
   }
  }
  }
  if(continuousBrowser){
   // Same real browser profile and fixture DB: first human result has
   // already been observed on A/B and the one voluntary spectator C.
   const readProgress=actor=>({...sqlite.prepare('SELECT points,rep,wins,influence FROM ordinary_draft_progress WHERE actor_id=?').get('ordinary-network-'+actor)});
   const beforeA=readProgress(a),beforeB=readProgress(b),beforeC=readProgress(c);
   assert.deepEqual((await readOrdinaryProgressSnapshot(db)).snapshot.settled,[id]);
   assert.ok(!(await A.locator('.sb-card-head').filter({hasText:'Входящий спор'}).count()));
   await A.evaluate(()=>{const key=Game.SocialConfig.STORAGE_KEY,old=JSON.parse(localStorage.getItem(key));localStorage.setItem(key,JSON.stringify({...old,ordinaryNpcInitiative:true}));});
   browserPhase.set(A,'continuous-enable-ordinary-npc');await A.reload({waitUntil:'domcontentloaded'});await A.bringToFront();
   await A.locator('.sb-card-head').filter({hasText:'Входящий спор'}).waitFor({state:'visible',timeout:70000});
   const second=sqlite.prepare('SELECT battle_id,npc_opponent_id FROM ordinary_draft_chat_battle_creates WHERE npc_incoming=1').get();assert.ok(second&&second.battle_id!==id);
   const secondId=second.battle_id,active=A.locator('.sb-card[data-battle-id="'+secondId+'"]');
   await active.locator('.sb-commit').waitFor({state:'visible',timeout:15000});
   assert.deepEqual(readProgress(a),beforeA);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM gameplay_battle_text_commits WHERE battle_id=? AND side=\'A\'').get(secondId).n,0);
   assert.equal(sqlite.prepare('SELECT source_id FROM ordinary_draft_ledger WHERE entry_id=?').get(secondId+':entry-debit:fee').source_id,second.npc_opponent_id);
   await active.getByLabel('Тип атаки',{exact:true}).selectOption('N');await active.getByLabel('Тип защиты',{exact:true}).selectOption('S');
   const plate=active.getByRole('textbox',{name:'Реплика, нажми чтобы изменить'}).first();await plate.click();await plate.fill('Я готов обсудить факты и ответить за свои слова.');await plate.press('Enter');
   clock=Math.max(clock+1000,Date.now()+1000);await active.getByRole('button',{name:'Готово',exact:true}).click();
   await A.waitForFunction(bid=>Game.SocialBattles.controller.state.views.get(bid)?.revealed===true,secondId,{timeout:15000});
   const nextVote=sqlite.prepare('SELECT v.vote_id,d.deadline_at_ms FROM gameplay_social_votes v JOIN gameplay_social_vote_deadlines d ON d.vote_id=v.vote_id WHERE v.battle_id=?').get(secondId);assert.ok(nextVote);
   clock=nextVote.deadline_at_ms+1;await worker.scheduled({});
   const nextTally=sqlite.prepare('SELECT status,final_choice,count_a,count_b,npc_count,human_count FROM gameplay_social_vote_deadlines WHERE vote_id=?').get(nextVote.vote_id);
   assert.deepEqual([nextTally.status,nextTally.npc_count,nextTally.human_count,nextTally.count_a+nextTally.count_b],['closed',7,0,7]);
   const finalA=readProgress(a);assert.deepEqual(readProgress(b),beforeB);assert.deepEqual(readProgress(c),beforeC);
   // End this bounded fixture after the second completed battle; the real
   // network initiative timer already created it through its normal UI.
   await A.evaluate(()=>{const key=Game.SocialConfig.STORAGE_KEY,old=JSON.parse(localStorage.getItem(key));localStorage.setItem(key,JSON.stringify({...old,ordinaryNpcInitiative:false}));});
   browserPhase.set(A,'continuous-resume-same-player');await A.reload({waitUntil:'domcontentloaded'});
   await A.waitForFunction(want=>{const p=Game.SocialBattles?.controller?.state?.me?.ordinaryProgress?.progress;return p?.points===want.points&&p?.rep===want.rep&&p?.wins===want.wins&&p?.influence===want.influence;},finalA,{timeout:15000});
   await A.waitForFunction(want=>document.getElementById('mePoints')?.textContent===String(want.points)&&document.getElementById('meRep')?.textContent===String(want.rep),finalA,{timeout:15000});
   for(const bid of [id,secondId]){
    const history=A.locator('#ordinaryNetworkEvents [data-event-id="ordinary-result:'+bid+'"]');await history.waitFor({state:'visible',timeout:15000});assert.equal(await history.count(),1);
    const card=A.locator('.sb-card[data-battle-id="'+bid+'"]');await card.waitFor({state:'visible',timeout:15000});if(!await card.locator('.sb-body').count())await card.locator('.sb-card-head').click();
    await card.locator('.sb-recognized-outcome').waitFor({state:'visible',timeout:15000});
    const winner=bid===id?'Fictional Bravo':nextTally.final_choice==='A'?'Fictional Alpha':roster.find(n=>n.id===second.npc_opponent_id).name;
    assert.ok((await card.locator('.sb-recognized-outcome').innerText()).includes(winner));
   }
   const after=await readOrdinaryProgressSnapshot(db);assert.equal(after.snapshot.settled.length,2);assert.deepEqual(new Set(after.snapshot.settled),new Set([id,secondId]));assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM ordinary_draft_result WHERE battle_id IN (?,?)').get(id,secondId).n,2);await worker.scheduled({});assert.deepEqual(await readOrdinaryProgressSnapshot(db),after);
   console.log(tree+' ORDINARY_CONTINUOUS_EQUAL_BROWSER_PASS');
  }
  if(npcPublicHistory){
   // Same signed ordinary entry, two admitted fictional citizens, actual
   // ordinary NPC rounds; no new route or permission to vote as a fighter.
   const directNpcId=crypto.randomUUID(),drawNpcId=crypto.randomUUID();
   const pair=ids=>()=>ids.shift();
   clock=Math.max(clock+1000,Date.now()+1);
   const directNpc=await staging.runOrdinaryNpcCycleOnce({battleId:directNpcId,pickPair:pair(['npc_veteran','npc_weak']),pickMove:()=>0});
   assert.equal(directNpc.kind,'saved');assert.equal(directNpc.state.recognizedOutcome,'A_WIN');
   clock+=1000;
   const npcDraw=await staging.runOrdinaryNpcCycleOnce({battleId:drawNpcId,pickPair:pair(['npc_rin','npc_sad']),pickMove:()=>0});
   assert.equal(npcDraw.kind,'vote_pending');
   const nowCards=await staging.readOrdinaryNpcCardHistory();
   assert.ok(!nowCards.some(x=>x.battleId===drawNpcId));
   clock=npcDraw.deadlineAt;let i=0;
   const npcFinal=await staging.closeOrdinaryNpcEvent(drawNpcId,{random:()=>i++<4?0.1:0.9});
   assert.equal(npcFinal.kind,'saved');assert.equal(npcFinal.votes.length,7);
   const cards=await staging.readOrdinaryNpcCardHistory();
   assert.equal(cards.length,2);
   const npcReaction={id:"ordinary-result:"+directNpcId+":relationship:B",speaker:"Слабак",text:"@Ветеран, не хочу снова с тобой спорить"};
   assert.deepEqual(cards.find(x=>x.battleId===directNpcId).npcReaction,npcReaction);
   assert.equal(cards.find(x=>x.battleId===drawNpcId).npcReaction,undefined);
   const directCard=cards.find(x=>x.battleId===directNpcId),drawCard=cards.find(x=>x.battleId===drawNpcId);
   assert.equal(directCard.provenance,'ordinary-npc-direct-result');assert.equal(directCard.mechanicalOutcome,directCard.recognizedOutcome);assert.equal(directCard.mechanicalOutcome,'A_WIN');
   assert.equal(drawCard.provenance,'ordinary-npc-event-ballots');assert.equal(drawCard.mechanicalOutcome,'DRAW');
   // Both projections keep voteId null. Only verified direct provenance
   // supports the approved direct sentence; neither projects crowd copy.
   assert.equal(directCard.voteId,null);assert.equal(drawCard.voteId,null);
   const expectedNpcCopy=new Map([[directCard.eventId,['Победитель боя: Ветеран.','Итог боя стал официальным итогом.']],[drawCard.eventId,['Бой закончился вничью.']]]);
   for(const page of [A,B]){
    await page.reload({waitUntil:'domcontentloaded'});
    for(const card of cards){
     const row=page.locator('#ordinaryNetworkEvents [data-event-id="'+card.eventId+'"]');
     await row.waitFor({state:'visible',timeout:15000});
     assert.equal(await row.count(),1);
     assert.match(await row.locator('summary').innerText(),/Общий спор/);
     await row.locator('summary').click();
     assert.deepEqual(await row.locator('.sp-npc-dialogue .sp-plate').allTextContents(),card.npcDialogue.map(l=>l.speaker+': '+l.text));
     assert.equal(await row.locator('button,input').count(),0);
     const square=page.locator('#socialSpectatorRoot [data-npc-event-id="'+card.eventId+'"]');
     await square.waitFor({state:'visible',timeout:15000});assert.equal(await square.count(),1);
     assert.match(await square.locator('summary').innerText(),/Общий спор/);
     for(const target of [row,square]){
      const reaction=target.locator('.sp-npc-reaction');assert.equal(await reaction.count(),card.npcReaction?1:0);
      if(card.npcReaction){assert.ok(await reaction.isVisible());assert.equal(await reaction.getAttribute('data-reaction-id'),npcReaction.id);assert.equal(await reaction.innerText(),npcReaction.speaker+': '+npcReaction.text);}
     }
     await square.locator('summary').click();
     assert.deepEqual(await square.locator('.sp-npc-dialogue .sp-plate').allTextContents(),card.npcDialogue.map(l=>l.speaker+': '+l.text));
     assert.equal(await square.locator('button,input,textarea,[contenteditable=true]').count(),0);
     for(const target of [row,square]){
      const copy=target.locator('.sp-approved-copy');
      assert.deepEqual(await copy.allTextContents(),expectedNpcCopy.get(card.eventId));
      for(const line of await copy.all())assert.equal(await line.isVisible(),true);
     }
    }
    assert.equal(await page.locator('#socialSpectatorRoot [data-npc-event-id]').count(),2);
   }
   console.log(tree+' ORDINARY_NPC_EVENT_CARD_BROWSER_PASS');console.log(tree+' ORDINARY_NPC_SQUARE_CARD_BROWSER_PASS');
   console.log(tree+' ORDINARY_PUBLIC_NPC_REACTION_BROWSER_PASS');
   console.log(tree+' ORDINARY_COMMON_NPC_APPROVED_RESULT_COPY_BROWSER_PASS');
  }
  if(explicit){
   for(const [i,page] of pages.entries()){
    const local=localSaves[i];
    const checkpoint=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,local.key);
    assert.deepEqual(checkpoint,local.checkpoint);
    assert.equal(await page.evaluate(()=>window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true),false);
    if(privateChatEnabled&&i===0){
     const secret=revisionEnabled?"Личный текст исправлен":"Личный секрет Альфы и Браво";
     await page.locator('#ordinaryNetworkPrivatePreview').getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
     await page.locator('#ordinaryNetworkPrivateContacts').getByRole('button',{name:'Fictional Bravo',exact:true}).click();
     await page.locator('#ordinaryNetworkPrivateChatLog').getByText(secret,{exact:true}).waitFor({state:'visible',timeout:15000});
     browserPhase.set(page,'clear-session');
     await page.evaluate(()=>Game.SocialSession.clearSession());
     await page.waitForFunction(()=>document.getElementById('ordinaryNetworkPrivateChatLog')?.children.length===0&&document.getElementById('ordinaryNetworkPrivatePreview')?.hidden===true&&document.querySelector('#ordinaryNetworkPrivateChat input')?.disabled===true,null,{timeout:15000});
    }
    browserPhase.set(page,'return-local');
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}),page.getByRole('button',{name:'Вернуться в локальную игру'}).click()]);
    await page.waitForFunction(()=>window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true,null,{timeout:15000});
    assert.equal(await page.evaluate(()=>Game.LightOnboardingUI?.active?.()===true),false,'existing local fixture must not run first lesson');
    await page.evaluate(()=>Game.UI.stopLoops());
    assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
    assert.equal(await page.evaluate(()=>Game.__S.me.name),local.name);
    assert.equal(await page.locator('#ordinaryNetworkBattleMount').count(),0);
   }
   console.log(tree+' ORDINARY_EXPLICIT_MODE_BROWSER_CYCLE_PASS');
   console.log(tree+' ORDINARY_STAGING_COMPOSED_BROWSER_PASS');
  }
  if(aTraceEnabled)reportTrace();
  assert.deepEqual(errors,[]);
  console.log(tree+' ORDINARY_SIGNED_BROWSER_CYCLE_PASS');if(desktop)console.log(tree+' ORDINARY_DESKTOP_SIGNED_BROWSER_PASS');if(equalRank!=='y')console.log(tree+' ORDINARY_TERRITORY_EQUAL_RANK_BROWSER_PASS '+equalRank+' '+rankZone);
 }finally{for(const c of contexts)await c.close();await new Promise(resolve=>server.close(resolve));sqlite.close();}
}
const tls=makeTLS(),engine=process.env.BROWSER_ENGINE==='webkit'?webkit:chromium;
const browser=await engine.launch({headless:true,...(engine===chromium&&process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});
try{for(const tree of ['docs','AsyncScene/Web'])await run(browser,tree,tls)}finally{await browser.close();rmSync(tls.dir,{recursive:true,force:true})}
