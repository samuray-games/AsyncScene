import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','state.js','npcs.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}
const choices={A_WIN:[0.01,0.40,0.40,0.40],B_WIN:[0.40,0.40,0.01,0.40],DRAW:[0.01,0.01,0.01,0.01]};
const me=f=>JSON.stringify({me:f.s.me,rep:f.s.rep,progress:f.s.progress});
const start=(f,outcome)=>{f.random([0.01,0.13,0.9,0.4,...choices[outcome]]);return f.Game.UI.__fixtureRunEvent({source:'fixture-active-draft'});};
for(const outcome of ['A_WIN','B_WIN','DRAW'])test(`${outcome}: one active local NPC scheduler/crowd/economy/chat cycle`,()=>{
 const f=fresh(),beforePlayer=me(f),beforeWorld=f.E.sumPointsSnapshot().total,created=start(f,outcome);
 assert.ok(created.created===true,JSON.stringify(created));assert.equal(created.type,'npc_canonical_round');
 const owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);assert.deepEqual([owner.aId,owner.bId],['npc_weak','npc_sad']);assert.equal(owner.canonicalFinalState.mechanicalOutcome,outcome);
 if(outcome==='DRAW'){
  assert.equal(owner.state,'open');assert.equal(owner.crowd.cap,7);assert.equal(owner.endsAt-f.clock(),60000);assert.equal(f.s.chat.filter(m=>m.battleId===owner.id).length,5);
  for(let i=0;i<45 && owner.state==='open';i++){f.advance(2000);f.Game.Events.tick();}
  assert.equal(owner.state,'resolved');assert.equal(owner.crowd.decided,true);assert.ok(owner.canonicalLocalRecognition,JSON.stringify(owner));
  console.log('DRAW_CLOSE',JSON.stringify({recognized:owner.canonicalLocalRecognition,receipt:owner.canonicalNpcDecisiveEffectsReceipt,crowd:owner.crowd.winner,a:owner.aVotes,b:owner.bVotes}));
  assert.equal(Object.keys(owner.crowd.voters).length,7);assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.status,'applied');
  assert.equal(owner.canonicalNpcStage,'complete');assert.equal(owner.canonicalLocalTerminal.mechanicalOutcome,'DRAW');assert.equal(owner.canonicalLocalTerminal.recognizedOutcome,owner.canonicalLocalRecognition.recognizedOutcome);
  assert.equal(f.s.chat.filter(m=>m.battleId===owner.id).length,6);
 }else{
  assert.equal(owner.state,'resolved');assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.status,'applied');assert.equal(f.s.chat.filter(m=>m.battleId===owner.id).length,5);
  const w=outcome==='A_WIN'?owner.aId:owner.bId,l=w===owner.aId?owner.bId:owner.aId;
  assert.equal(f.s.players[w].points,12);assert.equal(f.s.players[l].points,8);
 }
 const after=JSON.stringify({chat:f.s.chat.filter(m=>m.battleId===owner.id),players:f.s.players,me:me(f)});assert.ok(f.Game.UI.finishLocalCanonicalNpcRound(owner));assert.equal(JSON.stringify({chat:f.s.chat.filter(m=>m.battleId===owner.id),players:f.s.players,me:me(f)}),after);
 assert.equal(me(f),beforePlayer);assert.equal(f.E.sumPointsSnapshot().total,beforeWorld);
 assert.equal(f.s.battles.length,0);assert.equal(f.s.events.filter(e=>e.id===owner.id).length,1);
 console.log(JSON.stringify({outcome,id:owner.id,rows:f.s.chat.filter(m=>m.battleId===owner.id).length,recognized:owner.canonicalNpcDecisiveEffectsReceipt.recognizedOutcome,fullCycle:true,playerUnchanged:true,worldPointsUnchanged:true}));
});

function finishCrowd(f,owner,random=0.9){f.random([],random);for(let i=0;i<40&&owner.state==='open';i++){f.advance(2000);f.Game.Events.tick();}assert.equal(owner.state,'resolved');assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.status,'applied');}
test('canonical draw with already full tax bank: actual net vote pot, opposite winner, no creation',()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total;
 for(const id of ['npc_toxic','npc_bandit'])assert.ok(f.E.transferPoints(id,'worldBank',f.s.players[id].points,'fixture_prepare').ok);
 assert.equal(f.E.getWorldBankBalance(),20);assert.equal(f.E.sumPointsSnapshot().total,world);
 const created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);finishCrowd(f,owner,0.9);
 assert.equal(owner.canonicalLocalRecognition.recognizedOutcome,'A_WIN');assert.equal(Object.keys(owner.crowd.voters).length,7);assert.equal(f.E.sumPointsSnapshot().total,world);
 const net=Object.values(owner.crowd.canonicalNetPaid).reduce((a,b)=>a+b,0); const ledger=(f.Game.__D.moneyLog||[]).filter(x=>x.battleId===owner.id&&x.reason==='crowd_vote_cost'&&x.targetId==='crowd:'+owner.id).reduce((a,x)=>a+x.amount,0); assert.ok(net>0);assert.equal(net,ledger);assert.equal(f.E.getPoolBalance('crowd:'+owner.id),0);
 assert.equal((f.Game.__D.moneyLog||[]).filter(x=>x.battleId===owner.id&&x.reason==='crowd_vote_pool_init').length,0);
 console.log(JSON.stringify({case:'draw-bank-full',recognized:owner.canonicalLocalRecognition.recognizedOutcome,net,worldPoints:world}));
});
test('canonical draw with zero eligible ordinary NPC: deadline neutral, no winner payout',()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total;
 for(const p of Object.values(f.s.players)){if(p.role==='crowd'&&!['npc_weak','npc_sad'].includes(p.id)&&p.npc)assert.ok(f.E.transferPoints(p.id,'worldBank',p.points,'fixture_prepare').ok);}
 const created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);assert.equal(owner.state,'open');
 f.advance(59999);f.Game.Events.tick();assert.equal(owner.state,'open');f.advance(1);f.Game.Events.tick();assert.equal(owner.state,'resolved');assert.equal(owner.canonicalLocalRecognition.recognizedOutcome,'DRAW');assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.status,'applied');assert.equal(Object.keys(owner.crowd.voters).length,0);assert.equal(f.E.sumPointsSnapshot().total,world);assert.equal(f.s.chat.filter(m=>m.battleId===owner.id).length,6);
 console.log(JSON.stringify({case:'draw-zero-eligible',recognized:'DRAW',votes:0,worldPoints:world}));
});
test('fictional ordinary player may vote once in same NPC event; seven total, no duplicate or emission',()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total;const created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);
 assert.equal(f.Game.Events.helpEvent(owner.id,'a'),true);const once=f.s.me.points;assert.equal(f.Game.Events.helpEvent(owner.id,'b'),false);assert.equal(f.s.me.points,once);finishCrowd(f,owner,0.9);
 assert.equal(Object.keys(owner.crowd.voters).length,7);assert.equal(owner.crowd.voters.me,'a');assert.equal(f.E.sumPointsSnapshot().total,world);
 console.log(JSON.stringify({case:'draw-one-fictional-player',votes:7,playerVote:owner.crowd.voters.me,worldPoints:world}));
});

for(const mode of ['signed','demo'])test(`existing ${mode} path not replaced by new canonical local NPC branch`,()=>{
 const f=fresh(mode);const created=start(f,'A_WIN');assert.equal(created.created,true);assert.notEqual(created.type,'npc_canonical_round');assert.equal(f.s.events.some(e=>e.canonicalNpcRound===true),false);
});
test('failed chat publication is not reported as a completed canonical fight or retried',()=>{
 const f=fresh();f.Game.UI.pushChat=()=>{};const created=start(f,'A_WIN');assert.equal(created.created,undefined);assert.equal(created.skipped,true);assert.equal(created.reason,'canonical_owner_review_required');
 const owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner);assert.equal(owner.canonicalNpcStage,'review_required');assert.equal(owner.canonicalLocalTerminal,undefined);
 const state=JSON.stringify(f.s.players);assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),false);assert.equal(JSON.stringify(f.s.players),state);
 f.advance(25000);const another=start(f,'A_WIN');assert.equal(another.skipped,true);assert.equal(f.s.events.filter(e=>e.canonicalNpcRound).length,1);
});
test('dismiss only the fictional spectator view; same NPC crowd continues',()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total,created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);assert.equal(f.Game.Events.helpEvent(owner.id,'skip'),true);assert.equal(owner.closed,true);assert.equal(owner.state,'open');finishCrowd(f,owner,0.9);assert.equal(owner.canonicalNpcStage,'complete');assert.equal(f.E.sumPointsSnapshot().total,world);
});
test('draw closure with missing completion hook marks owner incomplete, no false terminal',()=>{
 const f=fresh(),created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);assert.ok(owner?.canonicalNpcRound);delete f.Game.UI.finishLocalCanonicalNpcRound;f.random([],0.9);
 for(let i=0;i<40&&owner.state==='open';i++){f.advance(2000);f.Game.Events.tick();}
 assert.equal(owner.state,'review_required');assert.equal(owner.canonicalNpcStage,'review_required');assert.equal(owner.closed,true);assert.equal(owner.canonicalLocalTerminal,undefined);assert.equal(f.s.chat.filter(x=>x.battleId===owner.id&&x.id.endsWith(':summary')).length,0);
 f.advance(25000);const next=start(f,'A_WIN');assert.equal(next.skipped,true);assert.equal(f.s.events.filter(e=>e.canonicalNpcRound).length,1);
});
test('decisive exception during final chat does not masquerade as created or repeat consequences',()=>{
 const f=fresh();f.Game.UI.pushChat=()=>{throw Error('fictional render interruption');};const created=start(f,'A_WIN');assert.equal(created.skipped,true);const owner=f.s.events.find(e=>e.id===created.eventId);assert.equal(owner.state,'review_required');assert.equal(owner.canonicalNpcStage,'review_required');assert.equal(owner.closed,true);assert.equal(owner.canonicalLocalTerminal,undefined);const points=JSON.stringify(f.s.players);assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),false);assert.equal(JSON.stringify(f.s.players),points);
});

for(const [color,influence] of [['o',7],['r',15]])for(const outcome of ['A_WIN','B_WIN','DRAW'])test(`equal ${color} ${outcome}: real scheduler uses existing rank and effects`,()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total,player=me(f);
 const a=f.s.players.npc_weak,b=f.s.players.npc_sad;a.influence=influence;b.influence=influence+1;
 assert.equal(f.Game.Data.allowedColorsByInfluence(a.influence,a.role)[0],color);
 assert.equal(f.Game.Data.allowedColorsByInfluence(b.influence,b.role)[0],color);
 const created=start(f,outcome);assert.equal(created.type,'npc_canonical_round',JSON.stringify(created));
 const owner=f.s.events.find(e=>e.id===created.eventId);assert.equal(owner.canonicalFinalState.mechanicalOutcome,outcome);
 for(const role of ['A','B']){assert.equal(owner.canonicalFinalState.commits[role].selection.attackColor,color);assert.equal(owner.canonicalFinalState.commits[role].selection.defenseColor,color);}
 if(outcome==='DRAW'){finishCrowd(f,owner);assert.equal(Object.keys(owner.crowd.voters).length,7);}
 else {assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.recognizedOutcome,outcome);const w=outcome==='A_WIN'?a:b,l=w===a?b:a;assert.equal(w.points,12);assert.equal(l.points,8);}
 assert.equal(owner.canonicalNpcStage,'complete');assert.equal(owner.canonicalNpcDecisiveEffectsReceipt.status,'applied');assert.equal(f.s.chat.filter(m=>m.battleId===owner.id).length,outcome==='DRAW'?6:5);
 assert.equal(f.E.sumPointsSnapshot().total,world);assert.equal(me(f),player);const after=JSON.stringify(f.s.players);assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),true);assert.equal(JSON.stringify(f.s.players),after);
});


const rankInfluence={y:1,o:7,r:15},rankValue={y:1,o:2,r:3};
function chooseMixed(f,a,b,outcome){
 const values=[0.01,0.4,0.8],attacks=['N','P','T'],defenses=['S','C','G'];
 for(let i=0;i<3;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)for(let l=0;l<3;l++){
  const A={attackColor:a,defenseColor:a,attackType:attacks[i],defenseType:defenses[j],role:'crowd'},B={attackColor:b,defenseColor:b,attackType:attacks[k],defenseType:defenses[l],role:'crowd'};
  if(f.Game.TacticalCombatV1.resolve(A,B,'tactical_v1').mechanicalOutcome===outcome)return [values[i],values[j],values[k],values[l]];
 }
 throw Error('no mechanical outcome '+a+b+outcome);
}
for(const [ca,cb,mechanical,recognize] of [
 ['y','o','A_WIN','A_WIN'],['y','o','B_WIN','B_WIN'],['o','y','A_WIN','A_WIN'],['o','r','B_WIN','B_WIN'],['r','o','A_WIN','A_WIN'],['r','o','B_WIN','B_WIN'],
 ['y','r','B_WIN','B_WIN'],['r','y','A_WIN','A_WIN'],['y','r','DRAW','A_WIN'],['y','r','DRAW','B_WIN'],['r','y','DRAW','A_WIN'],['r','y','DRAW','B_WIN']
])test(`mixed ${ca}/${cb} ${mechanical}→${recognize}: real cycle, existing REP and points`,()=>{
 const f=fresh(),world=f.E.sumPointsSnapshot().total,player=me(f),a=f.s.players.npc_weak,b=f.s.players.npc_sad;
 a.influence=rankInfluence[ca];b.influence=rankInfluence[cb];a.rep=2;b.rep=2;
 const choices=chooseMixed(f,ca,cb,mechanical);
 f.random([0.01,0.13,0.9,0.4,...choices]);const created=f.Game.UI.__fixtureRunEvent({source:'fixture-active-draft'});assert.equal(created.type,'npc_canonical_round',JSON.stringify(created));
 const owner=f.s.events.find(e=>e.id===created.eventId);assert.equal(owner.canonicalFinalState.mechanicalOutcome,mechanical);
 for(const [side,color] of [['A',ca],['B',cb]]){const s=owner.canonicalFinalState.commits[side].selection;assert.equal(s.attackColor,color);assert.equal(s.defenseColor,color);}
 if(mechanical==='DRAW'){finishCrowd(f,owner,(recognize==='A_WIN')===(ca==='y')?0.9:0.5);assert.equal(Object.keys(owner.crowd.voters).length,7);}
 assert.equal(owner.canonicalLocalTerminal.recognizedOutcome,recognize);const w=recognize==='A_WIN'?a:b,l=w===a?b:a;
 const delta=recognize==='A_WIN'?rankValue[ca]-rankValue[cb]:rankValue[cb]-rankValue[ca];
 const gain=delta>=2?0:delta<=-2?2:1,loss=delta>=2?1:delta<=-2?-2:-1;
 const log=f.Game.__D.moneyLog.filter(x=>x.battleId===owner.id&&x.currency==='rep'&&x.reason?.startsWith('rep_battle_'));
 const actual=log.map(x=>[x.sourceId,x.targetId,x.amount]);const expected=[];
 if(gain)expected.push(['crowd_pool',w.id,gain]);
 if(loss>0)expected.push(['crowd_pool',l.id,loss]);else expected.push([l.id,'crowd_pool',-loss]);
 assert.deepEqual(JSON.parse(JSON.stringify(actual)),expected);
 assert.equal(owner.canonicalNpcStage,'complete');assert.equal(f.E.sumPointsSnapshot().total,world);assert.equal(me(f),player);
 const before=JSON.stringify(f.s.players);assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),true);assert.equal(JSON.stringify(f.s.players),before);
});
test('two-step upset retains insufficient stronger REP rather than overdrawing',()=>{
 const f=fresh(),a=f.s.players.npc_weak,b=f.s.players.npc_sad,world=f.E.sumPointsSnapshot().total;
 a.influence=1;b.influence=15;b.rep=1;
 f.random([0.01,0.13,0.9,0.4,...chooseMixed(f,'y','r','DRAW')]);const created=f.Game.UI.__fixtureRunEvent({source:'fixture-active-draft'});assert.equal(created.type,'npc_canonical_round');
 const owner=f.s.events.find(e=>e.id===created.eventId);finishCrowd(f,owner,0.9);assert.equal(owner.canonicalLocalTerminal.recognizedOutcome,'A_WIN');
 const log=f.Game.__D.moneyLog.filter(x=>x.battleId===owner.id&&x.currency==='rep'&&x.reason?.startsWith('rep_battle_'));
 assert.deepEqual(JSON.parse(JSON.stringify(log.map(x=>[x.sourceId,x.targetId,x.amount]))),[['crowd_pool',a.id,2]]);
 assert.equal(b.rep,1);assert.equal(owner.canonicalNpcStage,'complete');assert.equal(f.E.sumPointsSnapshot().total,world);
});

const archiveOf=f=>f.Game.OrdinaryHistory.forState(f.s), keyFor=name=>'AsyncScene_ordinary_npc_history_v1:'+encodeURIComponent(name);
const personalCard={kind:'ordinary-card-history',cards:[{id:'personal-test',finished:true,resolved:true,opponentId:'npc_weak',result:'win',localDraftExchange:{verdict:'win',sequence:[['me','Атака','л1'],['npc','Защита','л2'],['npc','Ответ','л3'],['me','Защита','л4']]}}]};
test('actual decisive NPC round immediately saves in the same archive; old personal row preserved, reload not a second battle',()=>{
 const f=fresh(),arch=archiveOf(f);assert.ok(arch);assert.equal(arch.capture(personalCard,id=>f.s.players[id].name).kind,'saved-history');assert.equal(JSON.parse(f.store.get(keyFor(f.s.me.name))).version,1);
 const created=start(f,'A_WIN'),owner=f.s.events.find(e=>e.id===created.eventId),archive=JSON.parse(f.store.get(keyFor(f.s.me.name)));
 assert.equal(owner.canonicalNpcStage,'complete');assert.equal(archive.version,2);assert.equal(archive.rows.length,1);assert.equal(archive.npcRows.length,1);
 const row=archive.npcRows[0];assert.equal(row.id,owner.id);assert.equal(row.aName,f.s.players[owner.aId].name);assert.equal(row.bName,f.s.players[owner.bId].name);assert.equal(row.result,'A_WIN');assert.deepEqual(row.lines.map(r=>r[2]),Array.from(owner.canonicalRoundLines,v=>v.text));
 const before=f.store.get(keyFor(f.s.me.name));assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),true);assert.equal(f.store.get(keyFor(f.s.me.name)),before);
 const oldHistoryStore=new Map(f.store);oldHistoryStore.delete('AsyncScene_ordinary_world_v1:'+encodeURIComponent(f.s.me.name));const reloaded=fresh('ordinary',oldHistoryStore);const old=archiveOf(reloaded).read();assert.equal(old.rows.length,1);assert.equal(old.npcRows.length,1);assert.equal(old.npcRows[0].id,owner.id);assert.equal(reloaded.s.events.some(e=>e.id===owner.id),false);
 const originalPoints=reloaded.E.sumPointsSnapshot().total;assert.equal(archiveOf(reloaded).read().npcRows[0].result,'A_WIN');assert.equal(reloaded.E.sumPointsSnapshot().total,originalPoints);
});
test('pending NPC draw never saved; after actual crowd final the recognized winner and all lines are saved once',()=>{
 const f=fresh(),a=archiveOf(f),created=start(f,'DRAW'),owner=f.s.events.find(e=>e.id===created.eventId);
 assert.equal(a.read().npcRows,undefined);assert.equal(a.captureNpcRound(owner,f.s).kind,'unchanged');finishCrowd(f,owner,0.9);
 const row=a.read().npcRows[0];assert.equal(row.result,owner.canonicalLocalTerminal.recognizedOutcome);assert.equal(row.lines.length,4);
 assert.equal(a.captureNpcRound(owner,f.s).kind,'unchanged');assert.equal(a.read().npcRows.length,1);
 assert.equal(a.capture(personalCard,id=>f.s.players[id].name).kind,'saved-history');assert.equal(a.read().npcRows.length,1);
});
test('ordinary archive stays profile-scoped; signed/demo cannot read local NPC history',()=>{
 const f=fresh();start(f,'B_WIN');assert.equal(archiveOf(f).read().npcRows.length,1);
 assert.equal(archiveOf(fresh('ordinary',new Map(f.store),'Other profile')).read().kind,'missing');
 assert.equal(archiveOf(fresh('demo',new Map(f.store))),null);
 const signedStore=new Map(f.store);signedStore.set('asynchronia.socialBattles.v1',JSON.stringify({enabled:true,apiOrigin:'http://127.0.0.1:4321'}));assert.equal(archiveOf(fresh('signed',signedStore)),null);
});
test('failed archive write never changes the actual round result or replays economy',()=>{
 const f=fresh();const fn=f.store.set.bind(f.store);f.store.set=(key,value)=>{if(key.startsWith('AsyncScene_ordinary_npc_history_v1:'))throw Error('fictional storage full');return fn(key,value);};
 const world=f.E.sumPointsSnapshot().total,created=start(f,'A_WIN'),owner=f.s.events.find(e=>e.id===created.eventId);assert.equal(owner.canonicalNpcStage,'complete');assert.equal(owner.canonicalLocalTerminal.recognizedOutcome,'A_WIN');assert.equal(archiveOf(f).read().npcRows,undefined);
 assert.equal(f.E.sumPointsSnapshot().total,world);const before=JSON.stringify(f.s.players);assert.equal(f.Game.UI.finishLocalCanonicalNpcRound(owner),true);assert.equal(JSON.stringify(f.s.players),before);
});
test('late history module attachment after ordinary boot requests one existing render only for saved NPC rows',()=>{
 const source=fresh();start(source,'A_WIN');const saved=new Map(source.store);
 saved.delete('AsyncScene_ordinary_world_v1:'+encodeURIComponent(source.s.me.name));const restored=fresh('ordinary',new Map(saved));let requested=0;restored.Game.UI.requestRenderAll=()=>requested++;
 const before=JSON.stringify({players:restored.s.players,events:restored.s.events}),history=restored.store.get(keyFor(restored.s.me.name));
 vm.runInContext(read('ordinary-history.js'),restored.ctx,{filename:'late-ordinary-history.js'});
 assert.equal(requested,1);assert.equal(JSON.stringify({players:restored.s.players,events:restored.s.events}),before);assert.equal(restored.store.get(keyFor(restored.s.me.name)),history);
 const freshWorld=fresh();let freshRequested=0;freshWorld.Game.UI.requestRenderAll=()=>freshRequested++;vm.runInContext(read('ordinary-history.js'),freshWorld.ctx);
 assert.equal(freshRequested,0);assert.equal(archiveOf(freshWorld).read().npcRows,undefined);
 const demo=fresh('demo',new Map(saved));let demoRequested=0;demo.Game.UI.requestRenderAll=()=>demoRequested++;vm.runInContext(read('ordinary-history.js'),demo.ctx);assert.equal(demoRequested,0);
});
test('product ordinary owner checkpoint: actual two rounds survive new world initialization and third round',()=>{
 const live=fresh(),world=live.E.sumPointsSnapshot().total,key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(live.s.me.name);
 assert.equal(live.resume.kind,'missing');
 // Execute the exact existing normal UI mirror update in the native fixture.
 const ui=read('ui-core.js'),from=ui.indexOf('      if (S.me && S.players && S.players["me"]) {',ui.indexOf('UI.updateMeNamePill();',ui.indexOf('UI.renderAll ='))),to=ui.indexOf('      const mi =',from);
 assert.ok(from>=0&&to>from);vm.runInContext('(function(){const S=Game.__S;'+ui.slice(from,to)+'})()',live.ctx);assert.equal(live.s.players.me.wins,live.s.me.wins);
 for(const outcome of ['A_WIN','DRAW']){
  const c=start(live,outcome),e=live.s.events.find(x=>x.id===c.eventId);assert.equal(c.type,'npc_canonical_round');
  if(outcome==='DRAW')finishCrowd(live,e,0.9);assert.equal(e.canonicalNpcStage,'complete');live.advance(90000);
 }
 assert.equal(JSON.parse(live.store.get(key)).dirty,true);assert.equal(live.hide().kind,'saved');const raw=live.store.get(key);assert.ok(raw,'actual settled-round checkpoint missing');const wrapper=JSON.parse(raw),saved=wrapper.checkpoint;assert.equal(wrapper.dirty,false);
 assert.equal(saved.state.events.length,2);assert.equal(saved.total,world);
 const resumed=fresh('ordinary',new Map(live.store),live.s.me.name,live.clock());assert.equal(resumed.resume.kind,'ready');
 assert.equal(resumed.E.sumPointsSnapshot().total,world);assert.equal(resumed.s.events.length,2);
 assert.equal(resumed.Game.__D.moneyLog.length,live.Game.__D.moneyLog.length);
 const players=f=>JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(f.s.players).filter(([id,p])=>id==='me'||p?.npc===true))));
 assert.deepEqual(players(resumed),players(live));
 assert.deepEqual(JSON.parse(resumed.store.get(key)).checkpoint,saved,'startup marks dirty without changing checkpoint');
 for(const f of [live,resumed]){const c=start(f,'B_WIN');assert.equal(c.type,'npc_canonical_round');assert.equal(f.s.events.find(e=>e.id===c.eventId).canonicalNpcStage,'complete');}
 assert.equal(resumed.s.events.length,3);assert.equal(resumed.E.sumPointsSnapshot().total,world);
 const newRecord=JSON.parse(resumed.store.get(key)).checkpoint,control=JSON.parse(live.store.get(key)).checkpoint;assert.equal(newRecord.state.events.length,3);
 assert.deepEqual(newRecord.economy,control.economy);assert.deepEqual(newRecord.state.players,control.state.players);assert.deepEqual(newRecord.state.events,control.state.events);
});
test('malformed ordinary checkpoint never seeds or rewrites it, other profiles unaffected',()=>{
 const name='Fictional player',key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name),data=new Map([[key,'not-json']]);
 const f=fresh('ordinary',data,name);assert.equal(f.resume.kind,'unavailable');assert.equal(data.get(key),'not-json');assert.equal(f.s.flags.started!==true,true);
 assert.equal(fresh('ordinary',new Map(data),'Another profile').resume.kind,'missing');
 assert.equal(fresh('demo',new Map(data),name).resume.kind,'not-ordinary');
});
test('interrupted session cannot silently restore an older checkpoint; explicit recovery preserves it',()=>{
 const live=fresh(),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(live.s.me.name);
 const c=start(live,'A_WIN');assert.equal(c.type,'npc_canonical_round');const raw=live.store.get(key),wrap=JSON.parse(raw);assert.equal(wrap.dirty,true);
 const interrupted=fresh('ordinary',new Map(live.store));assert.equal(interrupted.resume.kind,'recovery');assert.equal(interrupted.s.flags.started!==true,true);assert.equal(interrupted.store.get(key),raw);
 assert.equal(interrupted.Game.OrdinaryWorld.recoverLastConfirmed().kind,'saved');
 const clean=JSON.parse(interrupted.store.get(key));assert.equal(clean.dirty,false);assert.deepEqual(clean.checkpoint,wrap.checkpoint);
 const restored=fresh('ordinary',new Map(interrupted.store));assert.equal(restored.resume.kind,'ready');assert.equal(restored.s.events.length,1);
});
test('structurally damaged canonical receipt cannot become ready or replace saved bytes',()=>{
 const f=fresh(),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(f.s.me.name);start(f,'A_WIN');f.hide();
 const broken=JSON.parse(f.store.get(key));broken.checkpoint.state.events[0].canonicalNpcDecisiveEffectsReceipt.status='applying';
 const raw=JSON.stringify(broken),store=new Map(f.store);store.set(key,raw);
 const restored=fresh('ordinary',store);assert.equal(restored.resume.kind,'unavailable');assert.equal(restored.s.flags.started!==true,true);assert.equal(store.get(key),raw);
});
test('a stale session does not overwrite another observed checkpoint',()=>{
 const f=fresh(),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(f.s.me.name);start(f,'A_WIN');
 const later=JSON.parse(f.store.get(key));later.dirty=false;const raw=JSON.stringify(later);f.store.set(key,raw);
 assert.equal(f.hide().kind,'conflict');assert.equal(f.store.get(key),raw);
});
test('failed second owner apply blocks ordinary start and preserves checkpoint, retry does not seed',()=>{
 const f=fresh(),name=f.s.me.name,key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);start(f,'A_WIN');f.hide();
 const raw=f.store.get(key),restored=fresh('ordinary',new Map(f.store),name,f.clock(),true);
 assert.equal(restored.resume.kind,'unavailable');assert.equal(restored.s.flags.started!==true,true);
 assert.equal(restored.store.get(key),raw);assert.equal(restored.Game.OrdinaryWorld.resumeAtBoot(name).kind,'unavailable');
 assert.equal(restored.Game.OrdinaryWorld.beginSession().kind,'unavailable');assert.equal(restored.store.get(key),raw);
});
test('first interrupted empty-world marker requires explicit new world choice',()=>{
 const f=fresh(),name=f.s.me.name,key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name),raw=f.store.get(key);
 assert.equal(JSON.parse(raw).checkpoint,null);
 const interrupted=fresh('ordinary',new Map(f.store));assert.equal(interrupted.resume.kind,'new-recovery');assert.equal(interrupted.s.flags.started!==true,true);assert.equal(interrupted.store.get(key),raw);
 assert.equal(interrupted.Game.OrdinaryWorld.startEmptyInterruptedWorld().kind,'saved');assert.equal(interrupted.store.has(key),false);
 assert.equal(fresh('ordinary',new Map(interrupted.store)).resume.kind,'missing');
});
test('failed dirty marker write cannot start ordinary session',()=>{
 const store=new Map();const set=store.set.bind(store);
 store.set=(k,v)=>{if(k.startsWith('AsyncScene_ordinary_world_v1:'))throw Error('fictional storage full');return set(k,v);};
 const f=fresh('ordinary',store);assert.equal(f.resume.kind,'unavailable');assert.equal(f.s.flags.started!==true,true);
});
test('actual NPC early roster without derived player mirror saves and restores canonical account once',()=>{
 const f=fresh('ordinary',undefined,'Fictional player',1700000000000,false,true);
 assert.equal(f.s.players.me,undefined);assert.equal(Object.values(f.s.players).filter(p=>p?.npc===true).length,f.Game.NPC.PLAYERS.length);
 const c=start(f,'A_WIN');assert.equal(c.type,'npc_canonical_round');
 const key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(f.s.me.name);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,'saved');assert.equal(f.hide().kind,'saved');
 const wrapper=JSON.parse(f.store.get(key));assert.equal(wrapper.checkpoint.state.players.me,undefined);
 const resumed=fresh('ordinary',new Map(f.store),f.s.me.name,f.clock(),false,true);assert.equal(resumed.resume.kind,'ready');assert.equal(resumed.s.players.me,undefined);
 assert.equal(resumed.E.sumPointsSnapshot().total,f.E.sumPointsSnapshot().total);assert.equal(resumed.s.me.points,f.s.me.points);
});
