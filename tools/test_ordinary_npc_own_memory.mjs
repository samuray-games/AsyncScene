import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','ordinary-trophies.js':'ui/ordinary-trophies.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','state.js','npcs.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js','ordinary-trophies.js']) {let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;UI.__fixtureRunBattle = runNpcBattleOnce;UI.__fixtureMemoryTarget = ordinaryMemoryTarget;UI.__fixtureEmitOwnMemory = emitOwnOrdinaryRoundReaction;UI.__fixtureEmitWitnessMemory = emitOrdinaryWitnessReaction;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}


function create(f,kind="A_WIN",allowEither=false){
 const map={A_WIN:[0.01,0.40,0.40,0.40],DRAW:[0.01,0.01,0.01,0.01]};
 f.random([0.01,0.13,0.9,0.4,...map[kind]],0.9);
 const r=f.Game.UI.__fixtureRunEvent({source:"fixture-active-draft"});
 assert.equal(r.type,"npc_canonical_round");const e=f.s.events.find(x=>x.id===r.eventId);
 if(allowEither)assert.ok(["A_WIN","B_WIN"].includes(e.canonicalFinalState.mechanicalOutcome));else assert.equal(e.canonicalFinalState.mechanicalOutcome,kind);return e;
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


test("a participant's last confirmed round survives the native event prune and reload",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,first=create(f);const npc=S.players[first.aId];
 assert.equal(G.NPC.ownOrdinaryRoundFact(npc).eventId,first.id);
 const original=G.NPC.getAll;
 G.NPC.getAll=()=>[S.players.npc_meme,S.players.npc_rin];
 for(let i=0;i<12;i++){
  f.advance(25000);f.random([0.01,0.13,0.9,0.4,0.01,0.01,0.01,0.01],0.9);
  const r=G.UI.__fixtureRunEvent({source:"fixture-active-draft"});
  if(r.type!=="npc_canonical_round"){for(let j=0;j<35;j++){f.advance(2000);G.Events.tick();}continue;}
  const e=S.events.find(x=>x.id===r.eventId);assert.ok(![e.aId,e.bId].includes(npc.id));
  if(e.state==="open")for(let j=0;j<35&&e.state==="open";j++){f.advance(2000);G.Events.tick();}
  assert.equal(e.canonicalNpcStage,"complete");G.Events.tick();
 }
 G.NPC.getAll=original;f.advance(3000);G.Events.pruneResolved();
 const archived=G.OrdinaryHistory.forState(S).read().npcRows.some(x=>x.id===first.id),
  recent=S.events.some(x=>x.id===first.id),current=G.NPC.ownOrdinaryRoundFact(npc);
 console.log("OWN_MEMORY_RETENTION",JSON.stringify({archived,recent,ownFact:current?.eventId||null,events:S.events.length}));
 assert.equal(archived,true);assert.equal(recent,false);assert.equal(current.eventId,first.id);
 assert.equal(G.UI.__fixtureEmitOwnMemory(npc),true);
 assert.equal(G.UI.__fixtureEmitOwnMemory(npc),false);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);
 assert.equal(r.resume.kind,"ready");assert.equal(r.Game.NPC.ownOrdinaryRoundFact(r.s.players[npc.id]).eventId,first.id);
 assert.equal(r.Game.UI.__fixtureEmitOwnMemory(r.s.players[npc.id]),false);
});

test("different opponents retain separate last outcomes; old record cannot replace newer same-pair outcome",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,first=create(f),a=S.players[first.aId],b=S.players[first.bId];
 assert.equal(a.ordinaryOwnMemory[b.id].eventId,first.id);
 const c=S.players.npc_meme;G.NPC.getAll=()=>[a,c];
 f.advance(25000);const second=create(f,"A_WIN",true);
 assert.ok([second.aId,second.bId].includes(a.id));assert.ok([second.aId,second.bId].includes(c.id));
 assert.equal(a.ordinaryOwnMemory[b.id].eventId,first.id);assert.equal(a.ordinaryOwnMemory[c.id].eventId,second.id);
 assert.equal(G.NPC.ownOrdinaryRoundFact(a).eventId,second.id);
 assert.equal(G.NPC.ownOrdinaryRoundFact(b).eventId,first.id);
 G.NPC.getAll=()=>[a,b];f.advance(25000);const third=create(f,"A_WIN",true);
 assert.equal(a.ordinaryOwnMemory[b.id].eventId,third.id);assert.equal(a.ordinaryOwnMemory[c.id].eventId,second.id);
 assert.equal(G.NPC.rememberOwnOrdinaryRound(first),true);assert.equal(a.ordinaryOwnMemory[b.id].eventId,third.id);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);
 assert.equal(r.resume.kind,"ready");assert.equal(r.s.players[a.id].ordinaryOwnMemory[b.id].eventId,third.id);assert.equal(r.s.players[a.id].ordinaryOwnMemory[c.id].eventId,second.id);
});
test("a legacy event with no memory is retained on native prune; malformed stored memory remains untouched",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f),a=S.players[e.aId],b=S.players[e.bId];
 delete a.ordinaryOwnMemory;delete b.ordinaryOwnMemory;
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);
 delete a.ordinaryOwnMemory;delete b.ordinaryOwnMemory;
 f.advance(3000);G.Events.pruneResolved();assert.equal(S.events.some(x=>x.id===e.id),false);
 assert.equal(a.ordinaryOwnMemory[b.id].reactionId,e.id+":own-reaction:"+a.id);assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);
 assert.equal(f.hide().kind,"saved");const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),wrapper=JSON.parse(f.store.get(key));
 wrapper.checkpoint.state.players[a.id].ordinaryOwnMemory[b.id].reactionId="invalid marker";const invalid=JSON.stringify(wrapper);f.store.set(key,invalid);
 const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"unavailable");assert.equal(f.store.get(key),invalid);
});

test("inconsistent reciprocal memory, real owner outcome and marker conflicts are rejected without overwriting saved bytes",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f),a=S.players[e.aId],b=S.players[e.bId];
 assert.equal(G.UI.__fixtureEmitOwnMemory(a),true);assert.equal(f.hide().kind,"saved");
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),raw=f.store.get(key);
 for(const damage of [
  x=>delete x.players[b.id].ordinaryOwnMemory[a.id],
  x=>{x.players[b.id].ordinaryOwnMemory[a.id].block="victory";},
  x=>{x.players[a.id].ordinaryOwnMemory[b.id].block="defeat";x.players[b.id].ordinaryOwnMemory[a.id].block="victory";},
  x=>{x.players[a.id].ordinaryOwnMemory[b.id].reactionId=null;},
  x=>{x.players[b.id].ordinaryOwnMemory[a.id].reactionId=e.id+":own-reaction:"+b.id;},
  x=>{x.players[b.id].ordinaryOwnMemory[a.id].createdAt+=1;}
 ]){const wrapper=JSON.parse(raw);damage(wrapper.checkpoint.state);const invalid=JSON.stringify(wrapper);const store=new Map(f.store);store.set(key,invalid);
  const r=fresh("ordinary",store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"unavailable");assert.equal(store.get(key),invalid);}
 // A runtime marker conflict cannot be silently converted into a new reaction or forgotten by pruning.
 e.ordinaryOwnReactionIds[a.id]="wrong";assert.equal(G.NPC.ownOrdinaryRoundFact(a),null);assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);
 f.advance(3000);G.Events.pruneResolved();assert.ok(S.events.includes(e));
});
test("a current pending encounter at the same timestamp cannot leak an older remembered fact",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,old=create(f),a=S.players[old.aId];f.advance(25000);const pending=create(f,"DRAW");
 pending.canonicalFinalState={...pending.canonicalFinalState,createdAt:old.canonicalFinalState.createdAt};
 assert.equal(G.NPC.ownOrdinaryRoundFact(a),null);assert.equal(G.UI.__fixtureEmitOwnMemory(a),false);
});

test("character affects ordinary addressed lines only for its real last opponent",()=>{
 const expected={npc_hot:["не забыл наш прошлый спор","до сих пор бесит тот спор"],npc_weak:["не хочу снова с тобой спорить","ладно с тобой лучше не спорить"],npc_veteran:["за тот спор тебе уважение","сильный был ответ в том споре"]};
 for(const npcId of Object.keys(expected)){
  const f=normalFresh(),G=f.Game,S=f.s,npc=S.players[npcId],opponent=S.players.npc_meme,other=S.players.npc_rin;
  npc.influence=2;opponent.influence=2;G.NPC.getAll=()=>[opponent,npc];
  const origPick=G.Data.pick,choices=[0,1,1,1];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr[0]===0&&arr[1]===1&&arr[2]===2&&choices.length?choices.shift():origPick(arr);
  const e=create(f);G.Data.pick=origPick;assert.equal(e.aId,opponent.id);assert.equal(e.bId,npc.id);assert.equal(npc.ordinaryOwnMemory[opponent.id].block,"defeat");
  assert.ok(expected[npcId].includes(G.NPC.ordinaryRelationshipLine(npc,opponent)));
  assert.equal(G.NPC.ordinaryRelationshipLine(npc,other),"");assert.equal(G.NPC.ordinaryRelationshipLine(opponent,npc),"");
  const snapshot=JSON.stringify(S.events),points=f.E.sumPointsSnapshot().total,ledger=JSON.stringify(G.__D.moneyLog);
  f.random([],0.01);const line=G.NPC.generateChatLine(npc,{ordinaryAddressedAmbient:true});assert.ok(expected[npcId].some(x=>line==="@"+opponent.name+", "+x),line);
  f.random([],0.01);const nonAmbient=G.NPC.generateChatLine(npc,{source:"battle_reply"});assert.ok(!expected[npcId].some(x=>nonAmbient==="@"+opponent.name+", "+x));
  assert.equal(JSON.stringify(S.events),snapshot);assert.equal(f.E.sumPointsSnapshot().total,points);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
  S.flags.stage715Demo=true;assert.equal(G.NPC.ordinaryRelationshipLine(npc,opponent),"");S.flags.stage715Demo=false;
  f.advance(3000);G.Events.pruneResolved();assert.equal(S.events.some(x=>x.id===e.id),false);assert.equal(f.hide().kind,"saved");
  const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"ready");assert.ok(expected[npcId].includes(r.Game.NPC.ordinaryRelationshipLine(r.s.players[npcId],r.s.players[opponent.id])));
 }
});
test("new pending encounter suspends relationship line, a real draw earns Veteran respect",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,npc=S.players.npc_veteran,opponent=S.players.npc_meme;npc.influence=2;opponent.influence=2;G.NPC.getAll=()=>[opponent,npc];
 const original=G.Data.pick;let choices=[0,1,1,1];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr[0]===0&&arr[1]===1&&arr[2]===2&&choices.length?choices.shift():original(arr);
 const first=create(f);assert.equal(first.bId,npc.id);assert.ok(G.NPC.ordinaryRelationshipLine(npc,opponent));
 f.advance(25000);choices=[0,0,0,0];const next=create(f,"DRAW");assert.equal(next.state,"open");assert.equal(G.NPC.ordinaryRelationshipLine(npc,opponent),"");
 for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd"&&![next.aId,next.bId].includes(p.id)&&p.points>0)assert.ok(f.E.transferPoints(p.id,"worldBank",p.points,"fixture_prepare").ok);
 f.advance(60000);G.Events.tick();G.Data.pick=original;assert.equal(next.canonicalLocalTerminal.recognizedOutcome,"DRAW");
 assert.ok(["достойный был спор","уважаю твой ход в прошлом споре"].includes(G.NPC.ordinaryRelationshipLine(npc,opponent)));
});

test("only actual paid counted ordinary voter gets exact witness memory, one visible source row after prune/reload",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,absent=S.players.npc_veteran;
 const e=create(f,"DRAW");assert.equal(e.state,"open");
 assert.ok(f.E.transferPoints(absent.id,"worldBank",absent.points,"fixture_prepare").ok);assert.equal(absent.points,0);absent.balance=0;assert.equal(G.NPC.ordinaryWitnessFact(absent),null);
 for(let i=0;i<40&&e.state==="open";i++){f.advance(2000);G.Events.tick();}delete absent.balance;assert.equal(e.canonicalNpcStage,"complete");
 const witnesses=e.crowd.npcCountedIds.filter(id=>S.players[id]?.role==="crowd"&&e.crowd.npcPaidOrder.includes(id));assert.ok(witnesses.length>0);assert.ok(!witnesses.includes(absent.id));
 for(const p of Object.values(S.players)){if(witnesses.includes(p.id)){assert.equal(p.ordinaryWitnessMemory.eventId,e.id);assert.equal(p.ordinaryWitnessMemory.side,e.crowd.voters[p.id]);assert.equal(p.ordinaryWitnessMemory.outcome,e.canonicalLocalTerminal.recognizedOutcome);}else assert.equal(p.ordinaryWitnessMemory,undefined);}
 const voter=S.players[witnesses[0]],fact=G.NPC.ordinaryWitnessFact(voter),others=Object.values(S.players).filter(p=>!witnesses.includes(p.id));
 assert.equal(fact.eventId,e.id);for(const p of others)assert.equal(G.UI.__fixtureEmitWitnessMemory(p),false);
 const sum=f.E.sumPointsSnapshot().total,ledger=JSON.stringify(G.__D.moneyLog);f.advance(3000);G.Events.pruneResolved();assert.equal(S.events.some(x=>x.id===e.id),false);
 assert.equal(G.UI.__fixtureEmitWitnessMemory(voter),true);assert.equal(G.UI.__fixtureEmitWitnessMemory(voter),false);assert.equal(S.chat.filter(x=>x.id===fact.messageId).length,1);
 const row=S.chat.find(x=>x.id===fact.messageId);assert.equal(row.speakerId,voter.id);assert.equal(row.text,fact.statement);assert.equal(row.battleId,null);assert.equal(f.E.sumPointsSnapshot().total,sum);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"ready");assert.equal(r.Game.NPC.ordinaryWitnessFact(r.s.players[voter.id]).eventId,e.id);assert.equal(r.Game.UI.__fixtureEmitWitnessMemory(r.s.players[voter.id]),false);assert.equal(r.s.chat.filter(x=>x.id===fact.messageId).length,1);
});
test("a decisive fight without crowd creates no witness memory; conflicting saved witness side cannot load",()=>{
 const f=normalFresh(),G=f.Game,S=f.s;const first=create(f);assert.ok(Object.values(S.players).every(p=>p.ordinaryWitnessMemory===undefined));
 f.advance(25000);const e=create(f,"DRAW");for(let i=0;i<40&&e.state==="open";i++){f.advance(2000);G.Events.tick();}assert.equal(e.canonicalNpcStage,"complete");
 const voter=e.crowd.npcCountedIds[0];assert.ok(voter);assert.equal(f.hide().kind,"saved");const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),raw=f.store.get(key);
 for(const change of [x=>{x.side=x.side==="a"?"b":"a";},x=>{x.aId=voter;},x=>{x.reactionId="wrong";}]){
  const wrapper=JSON.parse(raw);change(wrapper.checkpoint.state.players[voter].ordinaryWitnessMemory);const invalid=JSON.stringify(wrapper),store=new Map(f.store);store.set(key,invalid);const r=fresh("ordinary",store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"unavailable");assert.equal(store.get(key),invalid);
 }
 S.flags.stage715Demo=true;assert.equal(G.NPC.ordinaryWitnessFact(S.players[voter]),null);
});

test("retained witness source conflict cannot be forgotten or produce a reaction",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,e=create(f,"DRAW");for(let i=0;i<40&&e.state==="open";i++){f.advance(2000);G.Events.tick();}assert.equal(e.canonicalNpcStage,"complete");
 const voter=S.players[e.crowd.npcCountedIds[0]],originalSide=e.crowd.voters[voter.id],record=JSON.stringify(voter.ordinaryWitnessMemory);assert.ok(G.NPC.ordinaryWitnessFact(voter));
 delete e.crowd.voters[voter.id];assert.equal(G.NPC.ordinaryWitnessFact(voter),null);assert.equal(G.UI.__fixtureEmitWitnessMemory(voter),false);assert.equal(G.NPC.rememberOrdinaryWitnesses(e),false);
 f.advance(3000);G.Events.pruneResolved();assert.ok(S.events.includes(e));assert.equal(JSON.stringify(voter.ordinaryWitnessMemory),record);
 e.crowd.voters[voter.id]=originalSide;voter.ordinaryWitnessMemory.reactionId="wrong";assert.equal(G.NPC.ordinaryWitnessFact(voter),null);assert.equal(G.NPC.rememberOrdinaryWitnesses(e),false);
 G.Events.pruneResolved();assert.ok(S.events.includes(e));voter.ordinaryWitnessMemory=JSON.parse(record);
 const source=e.canonicalLocalRecognition.source;e.canonicalLocalRecognition.source="wrong";assert.equal(G.NPC.ordinaryWitnessFact(voter),null);assert.equal(G.OrdinaryWorld.captureConfirmed().kind,"unavailable");e.canonicalLocalRecognition.source=source;
 assert.equal(G.NPC.rememberOrdinaryWitnesses(e),true);G.Events.pruneResolved();assert.equal(S.events.includes(e),false);assert.equal(G.NPC.ordinaryWitnessFact(voter).eventId,e.id);
});


test("integrated ordinary world, witnesses, personal trophy, reload, and next round",()=>{
 const f=normalFresh(),G=f.Game,S=f.s;
 let seed=0x24122026;f.ctx.Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const totals={attempts:0,canonical:0,decisive:0,draw:0,legacy:0,witnesses:0};
 for(let i=0;i<20;i++){
  f.advance(65000);const before=f.E.sumPointsSnapshot().total,r=G.UI.__fixtureRunEvent({source:"integrated-smoke"});totals.attempts++;
  if(r.type!=="npc_canonical_round"){if(r.created)totals.legacy++;for(let j=0;j<40;j++){f.advance(2000);G.Events.tick();}G.Events.pruneResolved();continue;}
  const e=S.events.find(x=>x.id===r.eventId);assert.ok(e);assert.ok([e.aId,e.bId].every(id=>S.players[id]?.role==="crowd"));
  for(let j=0;j<40&&e.state==="open";j++){f.advance(2000);G.Events.tick();}
  assert.equal(e.canonicalNpcStage,"complete");assert.ok(["A_WIN","B_WIN","DRAW"].includes(e.canonicalLocalTerminal.recognizedOutcome));totals.canonical++;
  if(e.canonicalFinalState.mechanicalOutcome==="DRAW")totals.draw++;else totals.decisive++;
  for(const id of [e.aId,e.bId]){const p=S.players[id];assert.ok(p.ordinaryOwnMemory[id===e.aId?e.bId:e.aId]);G.UI.__fixtureEmitOwnMemory(p);}
  const voters=(e.crowd?.npcCountedIds||[]).filter(id=>S.players[id]?.ordinaryWitnessMemory?.eventId===e.id);totals.witnesses+=voters.length;
  if(voters.length){const p=S.players[voters[0]];G.UI.__fixtureEmitWitnessMemory(p);assert.equal(G.UI.__fixtureEmitWitnessMemory(p),false);}
  assert.equal(f.E.sumPointsSnapshot().total,before);f.advance(3000);G.Events.pruneResolved();
 }
 assert.ok(totals.canonical>=5);assert.ok(totals.draw>0);assert.ok(totals.witnesses>0);
 // Complete a real ordinary personal fight with the existing local UI owner.
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 f.advance(181000);const npc=Object.values(S.players).find(p=>p.npc===true&&p.role==="crowd"&&p.points>1);assert.ok(npc);npc.influence=S.me.influence;
 const original=G.Data.pick,q=[0,1];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():original(arr);
 const started=G.Conflict.startWith(npc.id,{inlineDraftExchange:true});G.Data.pick=original;assert.equal(started.ok,true);const b=started.battle;b.localChatAnchor={messageId:"integrated-smoke-1",targetId:npc.id};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,0,0).ok,true);if(!b.finished){for(let i=0;i<65&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVote(b.id);}}assert.ok(b.finished&&b.resolved);
 const T=G.OrdinaryTrophies,t=T.get(b.id);assert.ok(t);assert.equal(t.result,b.result);assert.equal(S.chat.filter(m=>m.trophyId===b.id).length,0);assert.ok(T.publish(b.id).ok);assert.equal(T.publish(b.id).existing,true);
 const own=Object.fromEntries(Object.values(S.players).filter(p=>p.ordinaryOwnMemory).map(p=>[p.id,p.ordinaryOwnMemory])),witness=Object.fromEntries(Object.values(S.players).filter(p=>p.ordinaryWitnessMemory).map(p=>[p.id,p.ordinaryWitnessMemory])),points=f.E.sumPointsSnapshot().total;
 for(let j=0;j<40;j++){f.advance(2000);G.Events.tick();}G.Events.pruneResolved();const log=JSON.stringify(G.__D.moneyLog),byBattle=JSON.stringify(G.__D.moneyLogByBattle),recentCount=G.__D.moneyLog.length;
 assert.ok(recentCount>200,"actual native long session must exceed old checkpoint limit");const captured=f.hide();assert.equal(captured.kind,"saved");
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),raw=f.store.get(key),wrapper=JSON.parse(raw);assert.equal(wrapper.checkpoint.economy.recent.length,recentCount);
 const invalid=JSON.parse(raw);invalid.checkpoint.economy.recent[0]=invalid.checkpoint.economy.journal.length+1;const malformed=JSON.stringify(invalid);const badStore=new Map(f.store);badStore.set(key,malformed);const denied=fresh("ordinary",badStore,S.me.name,f.clock()+1);assert.equal(denied.resume.kind,"unavailable");assert.equal(badStore.get(key),malformed);
 const resumed=fresh("ordinary",f.store,S.me.name,f.clock()+1);assert.equal(resumed.resume.kind,"ready");
 const RS=resumed.s,R= resumed.Game;for(const [id,m] of Object.entries(own))assert.equal(JSON.stringify(RS.players[id].ordinaryOwnMemory),JSON.stringify(m));for(const [id,m] of Object.entries(witness))assert.equal(JSON.stringify(RS.players[id].ordinaryWitnessMemory),JSON.stringify(m));
 assert.ok(R.OrdinaryTrophies.get(b.id));assert.equal(RS.chat.filter(m=>m.trophyId===b.id).length,1);assert.equal(R.OrdinaryTrophies.sharedCard(RS.chat.find(m=>m.trophyId===b.id)).id,b.id);assert.equal(resumed.E.sumPointsSnapshot().total,points);assert.equal(JSON.stringify(R.__D.moneyLog),log);assert.equal(JSON.stringify(R.__D.moneyLogByBattle),byBattle);
 resumed.advance(65000);resumed.random([0.01,0.13,0.9,0.4,0.01,0.4,0.4,0.4],0.9);let next=R.UI.__fixtureRunEvent({source:"integrated-smoke-continue"});assert.ok(next.created);console.log("INTEGRATED_ORDINARY_SMOKE",JSON.stringify({...totals,recentCount,personal:b.result,trophy:1,pairMemoryNPCs:Object.keys(own).length,witnessNPCs:Object.keys(witness).length,resume:resumed.resume.kind,next:next.type}));
});

test("ordinary scheduled target respects confirmed character memory without extra rounds or immediate forced rematches",()=>{
 const f=normalFresh(),G=f.Game,S=f.s;const hot=S.players.npc_hot,weak=S.players.npc_weak,opponent=S.players.npc_meme,other=S.players.npc_rin,third=S.players.npc_veteran;
 for(const p of [hot,weak,opponent,other,third])p.influence=2;
 const original=G.Data.pick;
 function scheduled(a,b,pool=[a,b],escape=false){
  G.NPC.getAll=()=>pool;const idx=pool.indexOf(b);assert.equal(pool[0],a);assert.ok(idx>0);
  f.advance(65000);f.random([0.01,(idx+0.1)/pool.length,escape?0.01:0.9,0.4],0.9);
  let choices=[0,1,1,1];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&choices.length?choices.shift():original(arr);
  const before=S.events.length,points=f.E.sumPointsSnapshot().total,r=G.UI.__fixtureRunEvent({source:"fixture-memory-selection"});G.Data.pick=original;
  assert.equal(r.created,true);
  if(!escape){assert.equal(r.type,"npc_canonical_round");assert.equal(S.events.length,before+1);assert.equal(r.sourceId,a.id);assert.equal(f.E.sumPointsSnapshot().total,points);assert.equal(S.events.find(e=>e.id===r.eventId).canonicalNpcStage,"complete");}
  return r;
 }
 const loss=scheduled(opponent,hot);assert.equal(hot.ordinaryOwnMemory[opponent.id].block,"defeat");assert.equal(G.NPC.ordinaryPairMemory(hot,opponent).eventId,loss.eventId);
 // A newly defeated Hot does not force the most recent opponent immediately.
 assert.equal(scheduled(hot,other,[hot,opponent,other,third]).targetId,other.id);
 // After an intervening round, the existing scheduled selection favors the old loss.
 const rematch=scheduled(hot,third,[hot,opponent,other,third]);assert.equal(rematch.targetId,opponent.id);
 assert.equal(scheduled(hot,third,[hot,opponent,third]).targetId,third.id);
 scheduled(opponent,weak);assert.equal(weak.ordinaryOwnMemory[opponent.id].block,"defeat");
 assert.equal(scheduled(weak,opponent,[weak,opponent,other]).targetId,other.id);
 // If the only other eligible NPC is the former opponent, normal availability wins.
 assert.equal(scheduled(weak,opponent).targetId,opponent.id);
 // A legacy escape retains the original target and never uses memory selection.
 const escape=scheduled(hot,third,[hot,opponent,third],true);assert.equal(escape.type,"npc_escape");assert.equal(escape.targetId,third.id);
 console.log("ORDINARY_MEMORY_TARGET_NATIVE",JSON.stringify({hot:rematch.targetId,weak:other.id,escape:escape.targetId}));
});


test("memory preference never redirects into an existing open legacy event or personal battle",()=>{
 for(const mode of ["legacy","personal"]){
  const f=normalFresh(),G=f.Game,S=f.s,hot=S.players.npc_hot,opponent=S.players.npc_meme,other=S.players.npc_rin,third=S.players.npc_veteran;
  for(const p of [hot,opponent,other,third])p.influence=2;
  const original=G.Data.pick;
  function round(a,b){G.NPC.getAll=()=>[a,b];f.advance(65000);f.random([0.01,0.6,0.9,0.4],0.9);const q=[0,1,1,1];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():original(arr);const r=G.UI.__fixtureRunEvent({source:"busy-fixture"});G.Data.pick=original;assert.equal(r.type,"npc_canonical_round");return r;}
  round(opponent,hot);assert.equal(hot.ordinaryOwnMemory[opponent.id].block,"defeat");
  round(hot,other);G.NPC.getAll=()=>[hot,opponent,other,third];
  assert.equal(G.UI.__fixtureMemoryTarget(hot,third).id,opponent.id);
  if(mode==="legacy"){
   const legacy=G.Events.makeNpcEscapeEvent(opponent.id,other.id);assert.ok(legacy);G.Events.addEvent(legacy);assert.equal(legacy.state,"open");
  }else{
   G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
   opponent.influence=S.me.influence;f.advance(181000);const started=G.Conflict.startWith(opponent.id,{inlineDraftExchange:true});assert.ok(started.ok);assert.equal(started.battle.opponentId,opponent.id);assert.notEqual(started.battle.resolved,true);
  }
  const before=S.events.length,ledger=JSON.stringify(G.__D.moneyLog);
  assert.equal(G.UI.__fixtureMemoryTarget(hot,third).id,third.id);
  assert.equal(S.events.length,before);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
 }
});

function loadTerritory(f){
 const source=fs.readFileSync(new URL('../'+tree+'/ordinary-territory.js',import.meta.url),'utf8');
 vm.runInContext(source,f.ctx,{filename:'ordinary-territory.js'});return f.Game.OrdinaryTerritory;
}
test("local territory table, safe initial entry, actual blocked and allowed ordinary fights",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f);
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const expected={pond:["yy"],yard:["yy","oo","yo"],district:["oo","rr","or"],center:["rr"]};
 for(const [zone,pairs] of Object.entries(expected))for(const a of ["y","o","r"])for(const b of ["y","o","r"]){
  const pair=[a,b].sort((x,y)=>["y","o","r"].indexOf(x)-["y","o","r"].indexOf(y)).join("");
  const initiator=["y","o","r"].indexOf(a)<=["y","o","r"].indexOf(b)?"player":"npc";
  assert.equal(T.checkPair(zone,a,b,initiator,true).ok,pairs.includes(pair),zone+pair);
  if(a!==b)assert.equal(T.checkPair(zone,a,b,initiator,false).ok,false);
 }
 assert.equal(T.checkPair("yard","o","y","player",true).reason,"territory_weaker");
 assert.equal(T.checkPair("yard","y","o","npc",true).reason,"territory_weaker");
 assert.equal(T.checkPair("district","o","r","player",true).ok,true);
 assert.equal(T.checkPair("district","o","r","player",false).ok,false);
 assert.equal(T.ensureInitial(),"pond");assert.equal(S.me.locationId,"plaza");
 const low=S.players.npc_weak,orange=S.players.npc_hot,red=S.players.npc_veteran;low.influence=1;orange.influence=7;red.influence=15;
 const before=JSON.stringify(G.__D.moneyLog),balance=S.me.points,n=S.battles.length;
 assert.equal(G.Conflict.startWith(red.id,{inlineDraftExchange:true}).reason,"territory_gap");
 assert.equal(G.Conflict.startWith(orange.id,{inlineDraftExchange:true}).reason,"territory_rank");
 assert.equal(G.Conflict.incoming(orange.id,{inlineDraftExchange:true}).ok,false);
 assert.equal(S.me.points,balance);assert.equal(S.battles.length,n);assert.equal(JSON.stringify(G.__D.moneyLog),before);
 assert.equal(T.move("yard").ok,true);assert.equal(T.current(),"yard");assert.equal(S.me.locationId,"plaza");assert.equal(S.me.points,balance);
 assert.equal(f.hide().kind,"saved");const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name),raw=f.store.get(key);assert.equal(JSON.parse(raw).checkpoint.state.me.territoryId,"yard");
 const restored=fresh("ordinary",f.store,S.me.name,f.clock()+1),RT=loadTerritory(restored);
 assert.equal(restored.resume.kind,"ready");assert.equal(RT.current(),"yard");assert.equal(restored.s.me.locationId,"plaza");assert.equal(restored.s.me.points,balance);
 const invalid=JSON.parse(raw);invalid.checkpoint.state.me.territoryId="unknown";const bad=JSON.stringify(invalid),badStore=new Map([[key,bad]]);
 const rejected=fresh("ordinary",badStore,S.me.name,f.clock()+1);assert.equal(rejected.resume.kind,"unavailable");assert.equal(badStore.get(key),bad);
 const RG=restored.Game,RS=restored.s;RG.Stage7FirstExperience={isPending:()=>false};RG.Stage715Demo={isActive:()=>false};
 const started=RG.Conflict.startWith(orange.id,{inlineDraftExchange:true});assert.equal(started.ok,true,JSON.stringify(started));assert.equal(RT.move("district").reason,"territory_busy");
 const beforeDuplicate=RS.battles.length,ledger=JSON.stringify(RG.__D.moneyLog);assert.equal(RG.Conflict.startWith(orange.id,{inlineDraftExchange:true}).reason,"territory_busy");assert.equal(RS.battles.length,beforeDuplicate);assert.equal(JSON.stringify(RG.__D.moneyLog),ledger);
 console.log("ORDINARY_TERRITORY_NATIVE",JSON.stringify({initial:"pond",transition:RT.current(),safeDenied:true,adjacentStarted:true,duplicateDenied:true,location:S.me.locationId}));
});

test("territory denies new rematch before cost, acceptance rechecks a changed rank, legacy special routes unchanged",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f),npc=S.players.npc_weak;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 T.ensureInitial();npc.influence=S.me.influence;
 let losing;
 for(let a=0;a<3&&!losing;a++)for(let d=0;d<3&&!losing;d++)for(let na=0;na<3&&!losing;na++)for(let nd=0;nd<3&&!losing;nd++){
  const x=G.LocalDraftDuel.reveal(a,d,false,undefined,{me:"y",npc:"y"},{attack:na,defense:nd});
  if(x.verdict==="lose")losing={a,d,na,nd};
 }
 assert.ok(losing);const original=G.Data.pick,queue=[losing.na,losing.nd];G.Data.pick=arr=>Array.isArray(arr)&&arr.length===3&&arr.every((x,i)=>x===i)&&queue.length?queue.shift():original(arr);
 const started=G.Conflict.startWith(npc.id,{inlineDraftExchange:true});G.Data.pick=original;assert.ok(started.ok);
 const b=started.battle;b.localChatAnchor={messageId:"territory-rematch",targetId:npc.id};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,losing.a,losing.d).ok,true);assert.equal(b.finished,true);assert.equal(b.result,"lose");
 assert.equal(T.move("center").ok,true);const ledger=JSON.stringify(G.__D.moneyLog),count=b.rematchRequestCount||0,points=S.me.points;
 const blocked=G.Conflict.requestRematch(b.id);assert.equal(blocked.reason,"territory_rank");assert.equal(JSON.stringify(G.__D.moneyLog),ledger);assert.equal(S.me.points,points);assert.equal(b.rematchRequestCount||0,count);
 assert.equal(T.move("pond").ok,true);const req=G.Conflict.requestRematch(b.id);assert.ok(req.ok,JSON.stringify(req));assert.equal(T.move("yard").reason,"territory_busy");
 const afterRequest=JSON.stringify(G.__D.moneyLog),battles=S.battles.length;npc.influence=15;
 const rejected=G.Conflict.respondRematch(b.id,true,npc.id);assert.equal(rejected.reason,"territory_gap");assert.equal(rejected.closed,true);assert.equal(b.rematch.decided,true);assert.equal(b.rematch.accepted,false);assert.equal(JSON.stringify(G.__D.moneyLog),afterRequest);assert.equal(S.battles.length,battles);
 assert.equal(T.move("yard").ok,true);
 for(const p of Object.values(S.players).filter(p=>p.npc===true&&p.role!=="crowd"))assert.equal(T.checkPersonal(p.id,"player",true).ok,true);
});

test("ordinary automatic territory selection finds an available same-rank NPC instead of wasting attempts",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f),available=S.players.npc_weak;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};T.ensureInitial();
 for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd")p.influence=p===available?1:15;
 f.advance(65000); f.random([],0.99);
 const before=S.battles.length,original=G.Conflict.incoming;
 const calls=[];G.Conflict.incoming=(id,opts)=>{calls.push(id);return original(id,opts);};
 const r=G.UI.__fixtureRunBattle({source:"fixture-available-npc"});
 assert.equal(r.created,true,JSON.stringify({r,calls}));assert.deepEqual(calls,[available.id]);assert.equal(S.battles.length,before+1);assert.equal(S.battles[0].opponentId,available.id);
});

test("ordinary automatic territory selection with no eligible resident does not create a fallback duel",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f);
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};T.ensureInitial();
 for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd")p.influence=15;
 f.advance(65000);f.random([],0.99);
 const before=S.battles.length,ledger=JSON.stringify(G.__D.moneyLog),original=G.Conflict.incoming,calls=[];
 G.Conflict.incoming=(id,opts)=>{calls.push(id);return original(id,opts);};
 const r=G.UI.__fixtureRunBattle({source:"fixture-no-available-npc"});
 assert.equal(r.skipped,true);assert.equal(r.reason,"no_opponent");assert.equal(calls.length,0);assert.equal(S.battles.length,before);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
});

test("adjacent NPC invitation requires explicit acceptance before battle, refusal and expiry have no cost",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f),orange=S.players.npc_hot;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 T.ensureInitial();assert.equal(T.move("yard").ok,true);
 for(const p of Object.values(S.players))if(p.npc===true&&p.role==="crowd")p.influence=p===orange?7:15;
 const initial=S.battles.length,points=S.me.points,ledger=JSON.stringify(G.__D.moneyLog);
 assert.equal(G.Conflict.incoming(orange.id,{inlineDraftExchange:true}).ok,false);
 f.advance(65000);f.random([],0.99);
 const r=G.UI.__fixtureRunBattle({source:"fixture-invitation"});assert.equal(r.type,"ordinary_territory_offer");assert.equal(r.oppId,orange.id);
 const offer=T.currentOffer();assert.ok(offer);assert.equal(S.battles.length,initial);assert.equal(S.me.points,points);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
 assert.equal(T.propose(orange.id).ok,false);assert.equal(T.decline(offer.id).ok,true);assert.equal(T.accept(offer.id).ok,false);assert.equal(S.battles.length,initial);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
 assert.equal(T.canOffer(orange.id),false);f.advance(181000);
 const second=T.propose(orange.id);assert.ok(second.ok);f.advance(61000);assert.equal(T.currentOffer(),null);assert.equal(T.accept(second.offer.id).ok,false);assert.equal(S.battles.length,initial);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
 f.advance(181000);const third=T.propose(orange.id);assert.ok(third.ok);assert.equal(T.move("pond").ok,true);assert.equal(T.currentOffer(),null);assert.equal(T.accept(third.offer.id).ok,false);assert.equal(S.battles.length,initial);
 assert.equal(T.move("yard").ok,true);f.advance(181000);const fourth=T.propose(orange.id);assert.ok(fourth.ok);
 const accepted=T.accept(fourth.offer.id);assert.equal(accepted.ok,true,JSON.stringify(accepted));assert.equal(accepted.battle.opponentId,orange.id);assert.equal(accepted.battle.fromThem,true);assert.equal(S.battles.length,initial+1);assert.equal(T.accept(fourth.offer.id).ok,false);assert.equal(S.battles.length,initial+1);
 const f2=normalFresh(),G2=f2.Game,S2=f2.s,T2=loadTerritory(f2);
 G2.Stage7FirstExperience={isPending:()=>false};G2.Stage715Demo={isActive:()=>false};
 S2.me.influence=7;S2.influence=7;G2.__A.syncMeToPlayers();assert.equal(T2.ensureInitial(),"yard");
 const weak=S2.players.npc_weak;weak.influence=1;assert.equal(G2.Conflict.incoming(weak.id,{inlineDraftExchange:true}).ok,false);
 const lowOffer=T2.propose(weak.id);assert.ok(lowOffer.ok);assert.equal(S2.battles.length,0);
 const lowAccepted=T2.accept(lowOffer.offer.id);assert.equal(lowAccepted.ok,true);assert.equal(lowAccepted.battle.opponentId,weak.id);
 console.log("ORDINARY_TERRITORY_INVITE_NATIVE",JSON.stringify({refusal:true,expiry:true,zoneChange:true,accepted:accepted.battle.opponentId,weakerNpcAccepted:weak.id,once:true}));
});

test("an invitation becomes stale when a different real personal fight starts; unavailable NPC cannot offer",()=>{
 const f=normalFresh(),G=f.Game,S=f.s,T=loadTerritory(f),orange=S.players.npc_hot,weak=S.players.npc_weak;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};T.ensureInitial();assert.equal(T.move("yard").ok,true);
 S.jailed[orange.id]={until:f.clock()+10000};assert.equal(T.canOffer(orange.id),false);f.advance(11000);
 orange.balance=0;assert.equal(T.canOffer(orange.id),false);delete orange.balance;
 const offer=T.propose(orange.id);assert.ok(offer.ok);
 const other=G.Conflict.startWith(weak.id,{inlineDraftExchange:true});assert.ok(other.ok);
 const ledger=JSON.stringify(G.__D.moneyLog),count=S.battles.length;
 assert.equal(T.currentOffer(),null);assert.equal(T.accept(offer.offer.id).ok,false);assert.equal(T.canOffer(orange.id),false);
 assert.equal(S.battles.length,count);assert.equal(JSON.stringify(G.__D.moneyLog),ledger);
});
