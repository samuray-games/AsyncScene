import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','state.js','npcs.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-arguments.js',import.meta.url),'utf8'),ctx,{filename:'conflict-arguments.js'});
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}
import {planOrdinaryNpcVotePayment,planOrdinaryNpcEventCrowd} from '../gameplay-server/src/ordinary-progress/ordinary-npc-vote-payment.local.mjs';
const cases=[[0,0],[1,0],[2,19],[20,19],[21,19],[10,20],[21,20],[25,21]];
for(const [points,bank] of cases)test('native ordinary vote payment '+points+' at bank '+bank,()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,E=f.E;
 const npcId='npc_hot',pool=E.getCrowdPoolId('ordinary-payment-fixture');
 assert.equal(E.getPoolBalance('worldBank'),0);
 let left=bank;
 for(const id of ['npc_queen','npc_veteran','npc_yuna']){
  const amount=Math.min(left,E.getAccountBalance(id));if(amount){assert.equal(E.transferPoints(id,'worldBank',amount,'fixture_bank_seed',{battleId:'fixture_bank_seed'}).ok,true);left-=amount;}
 }
 assert.equal(left,0);
 const npc=f.s.players[npcId];
 G._withPointsWrite(()=>{npc.points=points;});
 assert.equal(E.getAccountBalance(npcId),points);
 E.ensurePool(pool);
 const beforeBank=E.getPoolBalance('worldBank'),beforePool=E.getPoolBalance(pool);
 assert.equal(beforeBank,bank);
 const beforeLedger=G.__D.moneyLog.length;
 const expected=planOrdinaryNpcVotePayment(points,bank);
 const price=E.calcFinalPrice({basePrice:1,actorPoints:points,priceKey:'vote'});
 const paid=E.transferCrowdVoteCost(npcId,pool,price.finalPrice,{battleId:'ordinary-payment-fixture',priceKey:'vote',mult:price.mult});
 if(expected.kind==='insufficient'){
  assert.equal(paid.ok,false);assert.equal(E.getAccountBalance(npcId),points);assert.equal(E.getPoolBalance('worldBank'),beforeBank);assert.equal(E.getPoolBalance(pool),beforePool);
  assert.equal(G.__D.moneyLog.slice(beforeLedger).filter(r=>r.reason==='world_tax_in'||r.reason==='crowd_vote_cost').length,0);
 }else{
  assert.equal(paid.ok,true);assert.equal(price.finalPrice,expected.gross);
  assert.equal(E.getAccountBalance(npcId),points-expected.gross);
  assert.equal(E.getPoolBalance('worldBank')-beforeBank,expected.tax);
  assert.equal(E.getPoolBalance(pool)-beforePool,expected.net);
  const rows=G.__D.moneyLog.slice(beforeLedger).filter(r=>r.reason==='world_tax_in'||r.reason==='crowd_vote_cost');
  assert.equal(rows.length,Number(expected.tax>0)+Number(expected.net>0));
  if(expected.tax>0)assert.ok(rows.some(r=>r.sourceId===npcId&&r.targetId==='worldBank'&&r.amount===expected.tax&&r.reason==='world_tax_in'));
  if(expected.net>0)assert.ok(rows.some(r=>r.sourceId===npcId&&r.targetId===pool&&r.amount===expected.net&&r.reason==='crowd_vote_cost'));
 }
});
test('invalid money inputs refuse a plan',()=>{
 for(const args of [[-1,0],[0,-1],[1.2,0],[1,NaN],['20',1],[2147483648,0],[1,2147483648]])assert.deepEqual(planOrdinaryNpcVotePayment(...args),{kind:'unavailable'});
});
test('closing plan cannot invent a paid witness or spend an unmatched pool',()=>{
 const npcs=Array.from({length:9},(_,i)=>({id:'npc_fixture_'+i,role:'crowd',points:9,rep:1}));
 const votes=npcs.slice(2).map(p=>({npcId:p.id,side:'A',gross:1,tax:1,net:0}));
 const base={battleId:'ordinary-fixture',participants:npcs.slice(0,2).map(p=>p.id),npcs,worldBankPoints:7,poolPoints:0,votes,outcome:'A_WIN',taxRules:{fallback:20,rate:0.25}};
 assert.equal(planOrdinaryNpcEventCrowd(base).kind,'planned');
 for(const change of [{votes:votes.slice(0,6)},{votes:[...votes.slice(0,6),votes[0]]},{votes:[...votes.slice(0,6),{...votes[6],npcId:base.participants[0]}]},{poolPoints:1},{votes:[...votes.slice(0,6),{...votes[6],gross:0}]},{outcome:'PENDING'}])
  assert.deepEqual(planOrdinaryNpcEventCrowd({...base,...change}),{kind:'unavailable'});
});
for(const [bankSeed,rich] of [[0,false],[19,false],[20,true]])test('actual ordinary NPC event gives witness facts only to seven counted paid NPCs '+bankSeed+' rich='+rich,()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s,E=f.E;
 let left=bankSeed;
 for(const id of ['npc_toxic','npc_bandit','npc_cop_a']){const amount=Math.min(left,E.getAccountBalance(id));if(amount){assert.equal(E.transferPoints(id,'worldBank',amount,'fixture_bank_seed',{battleId:'fixture_bank_seed'}).ok,true);left-=amount;}}
 assert.equal(left,0);
 if(rich)G._withPointsWrite(()=>{S.players.npc_hot.points=25;});
 f.random([0.01,0.13,0.9,0.4,0.01,0.4,0.9,0.01],0.9);
 const created=G.UI.__fixtureRunEvent({source:"fixture-active-draft"});
 assert.equal(created.type,"npc_canonical_round");
 const e=S.events.find(x=>x.id===created.eventId);
 assert.equal(e.canonicalFinalState.mechanicalOutcome,"DRAW");
 const npcs=Object.values(S.players).filter(p=>p.npc===true||p.id?.startsWith('npc_')).map(p=>({id:p.id,role:p.role,points:p.points|0,rep:p.rep|0}));
 const world=new Map(npcs.map(p=>[p.id,{...p}]));
 const poolId=E.getCrowdPoolId(e.id),ledgerStart=G.__D.moneyLog.length;
 let bank=E.getPoolBalance('worldBank'),pool=E.getPoolBalance(poolId);
 f.random([],0.9);for(let i=0;i<40&&e.state==="open";i++){f.advance(2000);G.Events.tick();}
 assert.equal(e.canonicalNpcStage,"complete");
 const paid=e.crowd.npcPaidOrder.slice(),counted=e.crowd.npcCountedIds.slice();
 assert.equal(paid.length,7);assert.equal(counted.length,7);assert.equal(new Set(counted).size,7);
 assert.deepEqual([...paid].sort(),[...counted].sort());
 const rows=G.__D.moneyLog.filter(x=>String(x.battleId)===String(e.id)&&Number.isFinite(x.amount));
 const receipts=new Map();
 const isCloseRow=r=>String(r.battleId)===String(e.id)&&(['crowd_vote_refund','crowd_vote_refund_majority','crowd_vote_remainder_split_a','crowd_vote_remainder_split_b','rep_crowd_vote_majority','rep_crowd_vote_minority'].includes(r.reason)||(r.reason==='npc_activity_tax'&&String(r.meta?.sourceReason||'').startsWith('crowd_vote_')));
 // Observe the native journal before the first closing effect. The world bank
 // can pay income between votes; do not reuse the first bank balance.
 for(const r of G.__D.moneyLog.slice(ledgerStart)){
  if(isCloseRow(r))break;
  if(!Number.isFinite(r.amount)||!r.amount||!r.sourceId||!r.targetId)continue;
  if(String(r.battleId)===String(e.id)&&['world_tax_in','crowd_vote_cost'].includes(r.reason)&&!receipts.has(r.sourceId)){
   const plan=planOrdinaryNpcVotePayment(world.get(r.sourceId).points,bank);
   assert.equal(plan.kind,'planned');receipts.set(r.sourceId,plan);
  }
  const src=world.get(r.sourceId),dst=world.get(r.targetId);
  if(r.currency==='rep'||String(r.reason).startsWith('rep_')){
   if(src)src.rep=Math.max(0,src.rep-r.amount);if(dst)dst.rep=Math.max(0,dst.rep+r.amount);
  }else{
   if(src)src.points-=r.amount;if(dst)dst.points+=r.amount;
   if(r.sourceId==='worldBank')bank-=r.amount;if(r.targetId==='worldBank')bank+=r.amount;
   if(r.sourceId===poolId)pool-=r.amount;if(r.targetId===poolId)pool+=r.amount;
  }
 }
 for(const id of paid){
  const plan=receipts.get(id);assert.ok(plan);
  const costs=rows.filter(r=>r.sourceId===id&&['world_tax_in','crowd_vote_cost'].includes(r.reason));
  assert.equal(costs.reduce((n,r)=>n+r.amount,0),plan.gross);
  assert.equal(costs.filter(r=>r.reason==='world_tax_in').reduce((n,r)=>n+r.amount,0),plan.tax);
  assert.equal(costs.filter(r=>r.reason==='crowd_vote_cost').reduce((n,r)=>n+r.amount,0),plan.net);
  const fact=G.NPC.ordinaryWitnessFact(S.players[id]);
  assert.ok(fact);assert.equal(fact.eventId,e.id);assert.equal(fact.speakerId,id);
 }
 for(const p of Object.values(S.players).filter(p=>p.npc&&p.role==='crowd'&&!counted.includes(p.id)))assert.equal(G.NPC.ordinaryWitnessFact(p),null);
 const plan=planOrdinaryNpcEventCrowd({battleId:e.id,participants:[e.aId,e.bId],npcs:[...world.values()],worldBankPoints:bank,poolPoints:pool,
  votes:paid.map(id=>({npcId:id,side:e.crowd.voters[id].toUpperCase(),...receipts.get(id)})),outcome:e.canonicalLocalTerminal.recognizedOutcome,taxRules:{fallback:20,rate:0.25}});
 assert.equal(plan.kind,'planned');
 const actual=rows.filter(isCloseRow).map(r=>[r.sourceId,r.targetId,r.amount,r.reason,r.currency==='rep'?'rep':'points']);
 assert.deepEqual(JSON.parse(JSON.stringify(actual)),plan.ledger.map(r=>[r.from,r.to,r.amount,r.reason,r.currency]));
 for(const id of counted){const p=plan.players.find(p=>p.id===id);assert.equal(p.points,S.players[id].points);assert.equal(p.rep,S.players[id].rep|0);}
 assert.equal(plan.poolBalance,0);
});
