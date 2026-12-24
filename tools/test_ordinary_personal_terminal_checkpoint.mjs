import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-trophies.js':'ui/ordinary-trophies.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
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
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}

function personal(mode){
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const p=S.players.npc_weak;
 assert.equal(G.Data.allowedColorsByInfluence(S.me.influence,S.me.role)[0],G.Data.allowedColorsByInfluence(p.influence,p.role)[0]);
 const orig=G.Data.pick, q=mode==="draw"?[1,0]:[0,1];G.Data.pick=arr=>arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():orig(arr);
 const created=G.Conflict.startWith(p.id,{inlineDraftExchange:true});G.Data.pick=orig;
 assert.equal(created.ok,true);const b=created.battle;b.localChatAnchor={messageId:"test-m1",targetId:p.id};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,0,0,mode==="authored"?{attack:"Отдельная реплика."}:undefined).ok,true);
 assert.equal(b.localDraftExchange.rulesVersion,"tactical_v1");assert.equal(b.localDraftExchange.verdict,mode==="draw"?"draw":"win");
 if(mode!=="direct"){assert.equal(b.status,"crowd");for(let i=0;i<65&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVote(b.id);}}
 assert.equal(b.finished,true);assert.equal(b.resolved,true);
 return {f,G,S,b};
}

for(const mode of ["direct","draw","authored"])test(mode+" terminal checkpoint protects confirmed result before later unfinished session",()=>{
 const {f,G,S,b}=personal(mode),key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);
 const raw=f.store.get(key),stored=JSON.parse(raw);
 assert.equal(stored.dirty,true);assert.ok(stored.checkpoint);
 assert.equal(stored.checkpoint.state.battles.find(x=>x.id===b.id).result,b.result);
 const confirmed={id:b.id,result:b.result,lines:JSON.stringify(b.localDraftExchange.sequence),total:f.E.sumPointsSnapshot().total,me:S.me.points,npc:S.players[b.opponentId].points,journal:JSON.stringify(G.__D.moneyLog)};
 assert.equal(G.OrdinaryHistory.forState(S).read().rows.find(x=>x.id===b.id).result,b.result);
 // A later genuine unfinished ordinary challenge cannot overwrite the last completed world.
 f.advance(181000);const pending=G.Conflict.startWith("npc_sad",{inlineDraftExchange:true});assert.equal(pending.ok,true);assert.equal(pending.battle.finished,false);
 const status=f.hide();assert.equal(status.kind,"pending");assert.equal(f.store.get(key),raw);
 const resumed=fresh("ordinary",f.store,S.me.name,f.clock()+1);
 assert.equal(resumed.resume.kind,"recovery");assert.equal(resumed.s.flags.started!==true,true);
 assert.equal(resumed.Game.OrdinaryWorld.recoverLastConfirmed().kind,"saved");
 const restored=fresh("ordinary",resumed.store,S.me.name,f.clock()+2),rB=restored.s.battles.find(x=>x.id===confirmed.id);
 assert.equal(restored.resume.kind,"ready");assert.equal(rB.result,confirmed.result);assert.equal(JSON.stringify(rB.localDraftExchange.sequence),confirmed.lines);
 assert.equal(restored.s.me.points,confirmed.me);assert.equal(restored.s.players[b.opponentId].points,confirmed.npc);assert.equal(restored.E.sumPointsSnapshot().total,confirmed.total);assert.equal(JSON.stringify(restored.Game.__D.moneyLog),confirmed.journal);
 assert.equal(restored.s.battles.some(x=>x.id===pending.battle.id),false);
});

test("another pending battle blocks terminal checkpoint and leaves last confirmed bytes unchanged",()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(S.me.name);
 assert.equal(G.OrdinaryWorld.captureConfirmed().kind,"saved");const previous=f.store.get(key);
 const p=G.Conflict.startWith("npc_sad",{inlineDraftExchange:true});assert.equal(p.ok,true);assert.equal(p.battle.finished,false);f.advance(1000);
 const orig=G.Data.pick,q=[0,1];G.Data.pick=arr=>arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():orig(arr);
 const r=G.Conflict.startWith("npc_weak",{inlineDraftExchange:true});G.Data.pick=orig;
 assert.equal(r.ok,true);const b=r.battle;assert.notEqual(b.id,p.battle.id);b.localChatAnchor={messageId:"fixture",targetId:b.opponentId};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,0,0).ok,true);assert.equal(b.finished,true);
 assert.equal(G.OrdinaryHistory.forState(S).read().rows.some(x=>x.id===b.id),true);
 assert.equal(G.OrdinaryWorld.captureStatus().kind,"pending");assert.equal(f.store.get(key),previous);
});

test("trophies derive actual completed personal history and never fabricate or automatically publish",()=>{
 for(const mode of ["direct","draw","authored"]){const {f,G,S,b}=personal(mode),T=G.OrdinaryTrophies;
 const before=JSON.stringify(S.chat),points=f.E.sumPointsSnapshot().total;const list=T.list();assert.equal(list.length,1);const t=list[0];assert.equal(t.id,b.id);assert.equal(t.result,b.result);assert.equal(t.me,S.me.name);assert.equal(t.opponent,S.players[b.opponentId].name);assert.deepEqual(JSON.stringify(t.lines.map(x=>x.text)),JSON.stringify(b.localDraftExchange.sequence.map(x=>x[2])));
 assert.ok(T.shareText(t).includes("Локальная игровая история"));assert.equal(JSON.stringify(S.chat),before);assert.equal(f.E.sumPointsSnapshot().total,points);
 assert.equal(T.publish("unknown").ok,false);assert.equal(T.publish(t.id).ok,true);assert.equal(T.publish(t.id).existing,true);const shared=S.chat.filter(m=>m.trophyId===t.id);assert.equal(shared.length,1);assert.equal(shared[0].speakerId,"me");assert.equal(shared[0].sourceTag,"ordinary_trophy_share");assert.equal(T.sharedCard(shared[0]).id,t.id);const oldText=shared[0].text;shared[0].text="wrong";assert.equal(T.publish(t.id).ok,false);assert.equal(T.sharedCard(shared[0]),null);shared[0].text=oldText;assert.equal(f.E.sumPointsSnapshot().total,points);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1);assert.equal(r.resume.kind,"ready");assert.equal(r.Game.OrdinaryTrophies.get(b.id).result,b.result);assert.equal(r.s.chat.filter(m=>m.trophyId===b.id).length,1);const archivedKey="AsyncScene_ordinary_npc_history_v1:"+encodeURIComponent(S.me.name);const history=JSON.parse(r.store.get(archivedKey));history.rows=[];r.store.set(archivedKey,JSON.stringify(history));assert.equal(r.Game.OrdinaryTrophies.get(b.id),null);assert.equal(r.Game.OrdinaryTrophies.sharedCard(r.s.chat.find(m=>m.trophyId===b.id)).id,b.id);
 S.flags.stage715Demo=true;assert.equal(T.list().length,0);
 }
 const x=fresh("signed",undefined,"Fictional player",1700000000000,false,true);assert.equal(x.Game.OrdinaryTrophies.list().length,0);
});
