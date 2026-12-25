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



const A={attackType:"N",defenseType:"C"},B={attackType:"T",defenseType:"S"};
const profileExpected={npc_hot:"a",npc_meme:"b",npc_veteran:"b",npc_weak:"b",npc_sad:"b",npc_troll:null,npc_rin:"a",npc_yuna:null};
test("style scores use existing preference arithmetic, opposing characters disagree and neutral/equal/invalid fall back",()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),N=f.Game.NPC,p=f.s.players;
 for(const [id,side] of Object.entries(profileExpected))assert.equal(N.ordinaryStyleJudgeSide(p[id],A,B),side,id);
 assert.equal(N.ordinaryStyleJudgeSide(p.npc_hot,A,A),null);
 assert.equal(N.ordinaryStyleJudgeSide(p.npc_toxic,A,B),null);
 assert.equal(N.ordinaryStyleJudgeSide(p.npc_hot,{attackType:"invalid",defenseType:"C"},B),null);
});
function beginPersonal(f,incoming=false,authored=false){
 const G=f.Game,S=f.s;G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const orig=G.Data.pick,q=[2,0];G.Data.pick=arr=>arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():orig(arr);
 const r=incoming?G.Conflict.incoming("npc_sad",{inlineDraftExchange:true}):G.Conflict.startWith("npc_sad",{inlineDraftExchange:true});G.Data.pick=orig;
 assert.equal(r.ok,true);const b=r.battle;b.localChatAnchor={messageId:"fixture-personal",targetId:b.opponentId};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,0,1,authored?{attack:"Новая вымышленная реплика."}:undefined).ok,true);
 assert.equal(b.localDraftExchange.verdict,"draw");assert.equal(b.status,"crowd");assert.equal(b.crowd.ordinaryStyleJudgesVersion,"ordinary_style_v1");
 return b;
}
for(const incoming of [false,true])test("actual personal crowd judges differ, correct A/B orientation, incoming="+incoming,()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s,b=beginPersonal(f,incoming,true);
 const original=G.NPC.getAll,world=f.E.sumPointsSnapshot().total;
 for(const [id,side] of [["npc_hot","a"],["npc_meme","b"],["npc_weak","b"]]){
  // Only the candidate voter is controlled, not its choice, price or native settlement.
  G.NPC.getAll=()=>[S.players[id]];f.random([],0.9);for(let i=0;i<8&&!b.crowd.voters[id];i++){f.advance(1000);G.Conflict.applyCrowdVote(b.id);}
  assert.equal(b.crowd.voters[id],incoming?(side==="a"?"b":"a"):side,id);
 }
 for(const id of ["npc_troll","npc_veteran","npc_rin","npc_yuna"]){
  G.NPC.getAll=()=>[S.players[id]];f.random([],0.9);for(let i=0;i<8&&!b.crowd.voters[id]&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVote(b.id);}
  assert.ok(b.crowd.voters[id],id);
  if(id==="npc_rin")assert.equal(b.crowd.voters[id],incoming?"b":"a","Rin actual recorded character vote");
 }
 G.NPC.getAll=original;for(let i=0;i<70&&!b.finished;i++){f.advance(1000);G.Conflict.applyCrowdVote(b.id);}
 assert.equal(b.finished,true);assert.equal(Object.keys(b.crowd.voters).length,7);
 assert.equal(f.E.sumPointsSnapshot().total,world);const before=JSON.stringify(b.crowd.voters),balance=f.E.sumPointsSnapshot().total,journal=JSON.stringify(G.__D.moneyLog);
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1),rb=r.s.battles.find(x=>x.id===b.id);
 assert.equal(r.resume.kind,"ready");assert.equal(JSON.stringify(rb.crowd.voters),before);assert.equal(rb.result,b.result);assert.equal(r.E.sumPointsSnapshot().total,balance);assert.equal(JSON.stringify(r.Game.__D.moneyLog),journal);
});
test("unmarked personal crowd and style ties retain old neutral side choice",()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s,b=beginPersonal(f);
 G.NPC.getAll=()=>[S.players.npc_hot];f.random([],0.95);
 delete b.crowd.ordinaryStyleJudgesVersion;
 assert.equal(G.NPC.voteInDraw(b).side,"defender");
 b.crowd.ordinaryStyleJudgesVersion="ordinary_style_v1";
 assert.equal(G.NPC.voteInDraw(b).side,"attacker");
 G.NPC.getAll=()=>[S.players.npc_yuna];f.random([],0.95);
 assert.equal(G.NPC.voteInDraw(b).side,"defender");
});
test("actual canonical NPC draw: seven native voices, different characters choose opposing sides",()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game,S=f.s,world=f.E.sumPointsSnapshot().total;
 f.random([0.01,0.13,0.9,0.4,0.01,0.4,0.9,0.01],0.9);const created=G.UI.__fixtureRunEvent({source:"fixture-active-draft"});
 assert.equal(created.type,"npc_canonical_round");const e=S.events.find(x=>x.id===created.eventId);assert.equal(e.canonicalFinalState.mechanicalOutcome,"DRAW");assert.equal(e.crowd.ordinaryStyleJudgesVersion,"ordinary_style_v1");
 assert.equal(e.canonicalFinalState.commits.A.selection.attackType,"N");assert.equal(e.canonicalFinalState.commits.B.selection.attackType,"T");
 // First two selected names are controlled by the random stream, others follow native voting.
 f.random([],0.9);for(let i=0;i<40&&e.state==="open";i++){f.advance(2000);G.Events.tick();}
 assert.equal(e.canonicalNpcStage,"complete");assert.equal(Object.keys(e.crowd.voters).length,7);assert.equal(e.crowd.voters.npc_hot,"a");assert.equal(e.crowd.voters.npc_meme,"b");assert.equal(e.crowd.voters.npc_veteran,"b");
 assert.equal(f.E.sumPointsSnapshot().total,world);const votes=JSON.stringify(e.crowd.voters),result=e.canonicalLocalTerminal.recognizedOutcome;
 assert.equal(f.hide().kind,"saved");const r=fresh("ordinary",f.store,S.me.name,f.clock()+1),re=r.s.events.find(x=>x.id===e.id);
 assert.equal(r.resume.kind,"ready");assert.equal(JSON.stringify(re.crowd.voters),votes);assert.equal(re.canonicalLocalTerminal.recognizedOutcome,result);
});
test("direct decisive battle never opens a judge vote; existing mechanical outcome and consequences unchanged",()=>{
 const f=fresh("ordinary",undefined,"Fictional player",1700000000000,false,true),G=f.Game;
 G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
 const orig=G.Data.pick,q=[0,1];G.Data.pick=arr=>arr.length===3&&arr.every((x,i)=>x===i)&&q.length?q.shift():orig(arr);
 const r=G.Conflict.startWith("npc_sad",{inlineDraftExchange:true});G.Data.pick=orig;assert.equal(r.ok,true);
 const b=r.battle;b.localChatAnchor={messageId:"fixture",targetId:b.opponentId};
 assert.equal(G.Conflict.commitLocalDraftExchange(b.id,0,0).ok,true);
 assert.equal(b.result,"win");assert.equal(b.finished,true);assert.equal(b.crowd,null);
});
