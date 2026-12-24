import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','state.js','npcs.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;UI.__fixtureEmitOwnMemory = emitOwnOrdinaryRoundReaction;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}


function create(f,kind="A_WIN"){
 const map={A_WIN:[0.01,0.40,0.40,0.40],DRAW:[0.01,0.01,0.01,0.01]};
 f.random([0.01,0.13,0.9,0.4,...map[kind]],0.9);
 const r=f.Game.UI.__fixtureRunEvent({source:"fixture-active-draft"});
 assert.equal(r.type,"npc_canonical_round");const e=f.s.events.find(x=>x.id===r.eventId);
 assert.equal(e.canonicalFinalState.mechanicalOutcome,kind);return e;
}
function normalFresh(){return fresh("ordinary",undefined,"Fictional player",1700000000000,false,true);}
test("winner and loser react to their own exact opponent once; unrelated NPC stays neutral; restore no duplication",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f);
 assert.equal(e.canonicalNpcStage,"complete");assert.equal(e.canonicalLocalTerminal.recognizedOutcome,"A_WIN");
 const a=S.players[e.aId],b=S.players[e.bId],out=S.players.npc_meme;
 const af=G.NPC.ownOrdinaryRoundFact(a),bf=G.NPC.ownOrdinaryRoundFact(b);
 assert.equal(af.block,"victory");assert.equal(af.opponentId,b.id);assert.equal(bf.block,"defeat");assert.equal(bf.opponentId,a.id);
 assert.equal(G.NPC.ownOrdinaryRoundFact(out),null);assert.equal(G.UI.__fixtureEmitOwnMemory(out),false);
 const points=f.E.sumPointsSnapshot().total,ledger=JSON.stringify(G.__D.moneyLog),h=JSON.stringify(G.OrdinaryHistory.forState(S).read());
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);assert.equal(G.UI.__fixtureEmitOwnMemory(b),true);
 const rows=[af,bf].map(x=>S.chat.find(m=>m.id===x.messageId));assert.equal(rows[0].speakerId,a.id);assert.equal(rows[1].speakerId,b.id);
 assert.ok(rows[0].text.startsWith("@"+b.name+", наш прошлый спор остался за мной"));assert.ok(rows[1].text.startsWith("@"+a.name+", наш прошлый спор остался за тобой"));
 assert.equal(rows[0].battleId,null);assert.equal(rows[1].battleId,null);
 assert.equal(e.ordinaryOwnReactionIds[a.id],af.messageId);assert.equal(e.ordinaryOwnReactionIds[b.id],bf.messageId);
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);assert.equal(G.UI.__fixtureEmitOwnMemory(b),false);
 assert.equal(S.chat.filter(m=>m.id===af.messageId).length,1);assert.equal(S.chat.filter(m=>m.id===bf.messageId).length,1);
 assert.equal(f.E.sumPointsSnapshot().total,points);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);assert.equal(JSON.stringify(G.OrdinaryHistory.forState(S).read()),h);
 const stored=JSON.parse(f.store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name)));assert.ok(stored.checkpoint.state.events.find(x=>x.id===e.id).ordinaryOwnReactionIds[a.id]);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1),RG=r.Game,RS=r.s;
 assert.equal(r.resume.kind,"ready");assert.equal(RG.UI.__fixtureEmitOwnMemory(RS.players[a.id]),false);assert.equal(RG.UI.__fixtureEmitOwnMemory(RS.players[b.id]),false);
 assert.equal(RS.chat.filter(m=>m.id===af.messageId).length,1);assert.equal(RS.chat.filter(m=>m.id===bf.messageId).length,1);
 assert.equal(r.E.sumPointsSnapshot().total,points);assert.equal(JSON.stringify(RG.__D.moneyLog),ledger);
});
test("newer pending own round blocks old result; resolved neutral round becomes the sole next reference",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,old=create(f),a=S.players[old.aId];
 f.advance(25000);const next=create(f,"DRAW");
 assert.equal(next.aId,old.aId);assert.equal(next.bId,old.bId);assert.equal(next.state,"open");
 assert.equal(G.NPC.ownOrdinaryRoundFact(a),null);assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);
 for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd"&&![next.aId,next.bId].includes(p.id)&&p.points>0)assert.ok(f.E.transferPoints(p.id,"worldBank",p.points,"fixture_prepare").ok);
 f.advance(60000);G.Events.tick();assert.equal(next.canonicalNpcStage,"complete");assert.equal(next.canonicalLocalTerminal.recognizedOutcome,"DRAW");
 const af=G.NPC.ownOrdinaryRoundFact(a),bf=G.NPC.ownOrdinaryRoundFact(S.players[next.bId]);
 assert.equal(af.eventId,next.id);assert.equal(af.block,"neutral");assert.equal(bf.block,"neutral");
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);assert.ok(S.chat.find(m=>m.id===af.messageId).text.includes("закончился вничью"));
 assert.equal(old.ordinaryOwnReactionIds,undefined);
});
test("bad receipt, failed append and conflicting stable chat message do not mark a reaction",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f),a=S.players[e.aId];
 const valid=e.canonicalNpcChatReceipt;e.canonicalNpcChatReceipt={...valid,status:"review_required"};
 assert.equal(G.NPC.ownOrdinaryRoundFact(a),null);assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);e.canonicalNpcChatReceipt=valid;
 const id=G.NPC.ownOrdinaryRoundFact(a).messageId,old=G.UI.pushChat;G.UI.pushChat=()=>{};
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);assert.equal(e.ordinaryOwnReactionIds,undefined);G.UI.pushChat=old;
 S.chat.push({id,name:"Чужой",text:"Чужая реплика",speakerId:"npc_meme",sourceTag:"ambient_npc_chat"});
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);assert.equal(e.ordinaryOwnReactionIds,undefined);assert.equal(S.chat.filter(m=>m.id===id).length,1);
 S.chat.splice(S.chat.findIndex(m=>m.id===id),1);assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);
});
test("confirmed existing matching message without marker does not append twice; nonordinary path does not react",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f),a=S.players[e.aId],fact=G.NPC.ownOrdinaryRoundFact(a);
 G.UI.pushChat({id:fact.messageId,name:a.name,speakerId:a.id,sourceTag:"ambient_npc_chat",text:fact.statement,preserveText:true});
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);assert.equal(S.chat.filter(m=>m.id===fact.messageId).length,1);
 assert.equal(e.ordinaryOwnReactionIds[a.id],fact.messageId);
 const b=S.players[e.bId];S.flags.stage715Demo=true;
 assert.equal(G.NPC.ownOrdinaryRoundFact(b),null);assert.equal(G.UI.__fixtureEmitOwnMemory(b),false);
 const signed=fresh("signed",undefined,"Fictional player",1700000000000,false,true);
 signed.s.events.unshift(JSON.parse(JSON.stringify(e)));
 const sb=signed.s.players[b.id];assert.ok(sb);assert.equal(signed.Game.NPC.ownOrdinaryRoundFact(sb),null);assert.equal(signed.Game.UI.__fixtureEmitOwnMemory(sb),false);
});
