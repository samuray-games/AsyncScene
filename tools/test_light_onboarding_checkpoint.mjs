import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'ordinary-territory.js':'ordinary-territory.js','light-onboarding-state.js':'conflict/light-onboarding-state.js','light-onboarding-tactics.js':'conflict/light-onboarding-tactics.js','state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false, lateResolver=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;store.set("AsyncScene_direct_default_nickname_v1",name);vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','light-onboarding-state.js','light-onboarding-tactics.js','state.js','npcs.js','ordinary-territory.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {if(lateResolver&&n==='tactical-resolver.js')continue;let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 const s=Game.__S;if(mode==='demo')s.flags.stage715Demo=true;let resume=Game.OrdinaryWorld.resumeAtBoot(name);if(['ready','missing'].includes(resume.kind)&&Game.OrdinaryWorld.beginSession(name).kind!=='saved')resume={kind:'unavailable'};if(!['ready','unavailable','recovery','new-recovery'].includes(resume.kind)&&!earlyRoster)Game.__A.seedPlayers();s.me.name=name;if(!['unavailable','recovery','new-recovery'].includes(resume.kind))s.flags.started=true;Game.UI={S:s,requestRenderAll(){}};
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}

test('bounded new guide receipt persists with exact ordinary roster and balance conservation',()=>{
 const name='Fictional tutorial player', f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,S=f.s;
 const W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
 const roster=Object.keys(S.players).sort(),total=f.E.sumPointsSnapshot().total;
 assert.equal(W.beginLightOnboarding().kind,'saved');
 const record=S.progress.lightOnboarding;
 assert.equal(record.phase,'greeting');
 assert.equal(S.players[id],record.guide);
 assert.deepEqual(Object.keys(S.players).sort(),roster);
 assert.ok(!G.NPC.getAll().some(x=>x.id===id));
 assert.equal(f.E.sumPointsSnapshot().total,total+G.Data.START_POINTS_NPC);
 assert.equal(f.E.sumPointsSnapshot().byId[id],G.Data.START_POINTS_NPC);
 assert.equal(W.beginLightOnboarding().kind,'unavailable');
 const k="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 assert.equal(JSON.parse(f.store.get(k)).checkpoint.state.players[id],undefined);
 assert.equal(record.chatExpandedAt,null);assert.equal(record.reminderAt,0);
 const beforeExpansion=f.store.get(k);
 assert.equal(W.advanceLightOnboarding('reply','раньше').kind,'unavailable');
 assert.equal(W.advanceLightOnboarding('reminder',f.clock()+10000).kind,'unavailable');
 assert.equal(f.store.get(k),beforeExpansion);
 assert.equal(W.advanceLightOnboarding('chatExpanded',f.clock()).kind,'saved');
 assert.equal(W.advanceLightOnboarding('reminder',f.clock()+9999).kind,'unavailable');
 assert.equal(W.advanceLightOnboarding('reminder',f.clock()+10000).kind,'saved');
 assert.equal(W.advanceLightOnboarding('reminder',f.clock()+10001).kind,'unavailable');
 assert.equal(W.advanceLightOnboarding('reply','привет').kind,'saved');
 assert.equal(W.advanceLightOnboarding('challenge','npc_weak').kind,'unavailable');
 assert.equal(W.advanceLightOnboarding('challenge',id).kind,'saved');
 assert.equal(W.advanceLightOnboarding('attack',1).kind,'saved');
 assert.equal(f.hide().kind,'saved');
 const r=fresh("ordinary",f.store,name,f.clock()+1);
 assert.equal(r.resume.kind,'ready');
 assert.equal(r.s.progress.lightOnboarding.phase,'choosing');
 assert.equal(r.s.progress.lightOnboarding.attack,1);
 assert.equal(r.s.progress.lightOnboarding.defense,null);
 assert.equal(r.s.players[id],r.s.progress.lightOnboarding.guide);
 assert.deepEqual(Object.keys(r.s.players).sort(),roster);
 assert.equal(r.E.sumPointsSnapshot().total,total+G.Data.START_POINTS_NPC);
 assert.equal(r.Game.OrdinaryWorld.beginLightOnboarding().kind,'unavailable');
 assert.equal(r.Game.OrdinaryWorld.advanceLightOnboarding('defense',2).kind,'saved');
 assert.equal(r.s.progress.lightOnboarding.defense,2);
 assert.equal(r.hide().kind,'saved');
 const good=r.store.get(k),bad=JSON.parse(good);bad.checkpoint.state.progress.lightOnboarding.guide.points+=1;bad.checkpoint.total+=1;r.store.set(k,JSON.stringify(bad));
 const corrupted=fresh("ordinary",r.store,name,f.clock()+2);
 assert.equal(corrupted.resume.kind,'unavailable');
 assert.equal(r.store.get(k),JSON.stringify(bad));
 console.log(tree+' LIGHT_OB_GUIDE_CHECKPOINT_PASS');
});
test('old world stays unchanged and cannot auto-start light onboarding on restore',()=>{
 const name='Old fictional player',f=fresh("ordinary",undefined,name,1700000000000,false,true);
 assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 assert.equal(f.hide().kind,'saved');
 const r=fresh("ordinary",f.store,name,f.clock()+1);
 assert.equal(r.resume.kind,'ready');assert.equal(r.Game.OrdinaryWorld.beginLightOnboarding().kind,'unavailable');
 assert.equal(r.s.progress.lightOnboarding,undefined);
 assert.equal(r.s.players[r.Game.LightOnboardingState.ID],undefined);
});

test('one real guide settlement, normal economy and safe card dismissal before reload',()=>{
 for(let a=0;a<3;a++)for(let d=0;d<3;d++){
  const name='Fictional native guide '+a+d,f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,S=f.s,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
  G.Stage7FirstExperience={isPending:()=>false};G.Stage715Demo={isActive:()=>false};
  assert.equal(W.beginLightOnboarding().kind,'saved');
  assert.equal(G.Conflict.startWith(id,{inlineDraftExchange:true}).ok,false);
  assert.equal(G.Conflict.incoming(id,{inlineDraftExchange:true}).ok,false);
  const init=f.E.sumPointsSnapshot().total,before={points:S.me.points,wins:S.me.wins,rep:S.rep,guide:S.players[id].points};
  assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
  for(const [event,value] of [['reply','hi'],['challenge',id],['attack',a],['defense',d]])assert.equal(W.advanceLightOnboarding(event,value).kind,'saved');
  assert.equal(S.battles.length,0);assert.equal(S.me.points,before.points);
  const settled=G.Conflict.settleLightOnboarding();assert.equal(settled.ok,true,JSON.stringify(settled));
  const b=settled.battle;assert.equal(b.result,'win');assert.equal(b.localDraftExchange.rulesVersion,'tactical_v1');
  assert.equal(S.progress.lightOnboarding.phase,'done');
  assert.equal(S.me.points,before.points+1);assert.equal(S.me.rep??S.rep,before.rep+2);assert.equal(S.me.wins,before.wins+1);assert.equal(S.players[id].points,before.guide-2);
  assert.equal(f.E.sumPointsSnapshot().total,init);assert.equal(S.battles.length,1);
  const rows=G.__D.moneyLogByBattle[b.id];assert.equal(rows.filter(x=>x.reason==='battle_entry').length,1);assert.equal(rows.filter(x=>x.reason==='battle_win_take').length,1);
  assert.equal(G.Conflict.settleLightOnboarding().ok,false);assert.equal(G.Conflict.requestRematch(b.id,id).ok,false);
  assert.equal(G.OrdinaryHistory.forState(S).read().rows.filter(x=>x.id===b.id).length,1);
  assert.equal(f.hide().kind,'saved');
  const r=fresh("ordinary",f.store,name,f.clock()+1);
  assert.equal(r.resume.kind,'ready');assert.equal(r.s.progress.lightOnboarding.phase,'done');
  assert.equal(r.s.me.points,before.points+1);assert.equal(r.s.me.wins,1);assert.equal(r.E.sumPointsSnapshot().total,init);
  assert.equal(r.Game.Conflict.settleLightOnboarding().ok,false);
  // Same state removal as the ordinary card-close path; actual browser click
  // belongs to later UI acceptance.
  r.s.battles=r.s.battles.filter(x=>x.id!==b.id);
  assert.equal(r.Game.OrdinaryWorld.captureConfirmed().kind,'saved');assert.equal(r.hide().kind,'saved');
  const r2=fresh("ordinary",r.store,name,f.clock()+2);
  assert.equal(r2.resume.kind,'ready');assert.equal(r2.s.progress.lightOnboarding.phase,'done');
  assert.equal(r2.s.battles.length,0);assert.equal(r2.s.me.wins,1);
  assert.equal(r2.Game.OrdinaryHistory.forState(r2.s).read().rows.filter(x=>x.id===b.id).length,1);
  assert.equal(r2.Game.Conflict.settleLightOnboarding().ok,false);
 }
 console.log(tree+' LIGHT_OB_NATIVE_GUIDE_SETTLEMENT_9_OF_9_PASS');
});
test('signed/demo paths deny new tutorial and failed save rolls back phase',()=>{
 for(const mode of ['signed','demo']){
  const f=fresh(mode,undefined,'Fictional '+mode,1700000000000,false,true);
  assert.equal(f.Game.OrdinaryWorld.beginLightOnboarding().kind,'unavailable');
  assert.equal(f.s.progress.lightOnboarding,undefined);
 }
 const name='Fictional save fail',f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,S=f.s;
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name),initial=f.store.get(key),set=f.ctx.localStorage.setItem;
 f.ctx.localStorage.setItem=(k,v)=>{if(k===key)throw Error('blocked');set(k,v)};
 assert.equal(W.beginLightOnboarding().kind,'unavailable');assert.equal(f.store.get(key),initial);assert.equal(S.progress.lightOnboarding,undefined);
 assert.equal(S.players[G.LightOnboardingState.ID],undefined);
 f.ctx.localStorage.setItem=set;assert.equal(W.beginLightOnboarding().kind,'saved');
 assert.equal(W.advanceLightOnboarding('chatExpanded',f.clock()).kind,'saved');
 const previous=f.store.get(key);f.ctx.localStorage.setItem=(k,v)=>{if(k===key)throw Error('blocked');set(k,v)};
 assert.equal(W.advanceLightOnboarding('reply','hi').kind,'unavailable');assert.equal(S.progress.lightOnboarding.phase,'greeting');assert.equal(f.store.get(key),previous);
});
test('failed terminal checkpoint never marks done; recovery settles once',()=>{
 const name='Fictional terminal fail',f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,'saved');
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [['reply','hi'],['challenge',id],['attack',0],['defense',0]])assert.equal(W.advanceLightOnboarding(event,value).kind,'saved');
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name),before=f.store.get(key),set=f.ctx.localStorage.setItem;
 f.ctx.localStorage.setItem=(k,v)=>{if(k===key)throw Error('blocked');set(k,v)};
 const attempted=G.Conflict.settleLightOnboarding();assert.equal(attempted.ok,false);assert.equal(attempted.reason,'checkpoint_failed');
 assert.equal(f.store.get(key),before);assert.equal(f.s.progress.lightOnboarding.phase,'choosing');
 assert.equal(G.Conflict.settleLightOnboarding().ok,false);
 assert.equal(G.OrdinaryHistory.forState(f.s).read().rows.length,0);
 const crashed=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(crashed.resume.kind,'recovery');
 assert.equal(crashed.Game.OrdinaryWorld.recoverLastConfirmed().kind,'saved');
 const resumed=fresh("ordinary",f.store,name,f.clock()+2);assert.equal(resumed.resume.kind,'ready');assert.equal(resumed.s.me.wins,0);
 assert.equal(resumed.s.progress.lightOnboarding.phase,'choosing');
 const finished=resumed.Game.Conflict.settleLightOnboarding();assert.equal(finished.ok,true,JSON.stringify(finished));
 assert.equal(resumed.s.me.wins,1);assert.equal(resumed.s.me.points,11);assert.equal(resumed.s.progress.lightOnboarding.phase,'done');
 assert.equal(resumed.Game.Conflict.settleLightOnboarding().ok,false);
 console.log(tree+' LIGHT_OB_SAVE_FAILURE_RECOVERY_PASS');
});
test('archive-only failure after accepted settlement repairs exact history without effects',()=>{
 const name='Fictional history fail',f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,'saved');
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [['reply','hi'],['challenge',id],['attack',1],['defense',2]])assert.equal(W.advanceLightOnboarding(event,value).kind,'saved');
 const archiveKey="AsyncScene_ordinary_npc_history_v1:"+encodeURIComponent(name),set=f.ctx.localStorage.setItem;
 f.ctx.localStorage.setItem=(k,v)=>{if(k===archiveKey)throw Error('archive blocked');set(k,v)};
 const settled=G.Conflict.settleLightOnboarding();
 assert.equal(settled.ok,false);assert.equal(settled.reason,'history_pending');assert.equal(f.s.progress.lightOnboarding.phase,'done');assert.equal(f.s.progress.lightOnboarding.historyVerified,false);
 const balance=f.s.me.points,rep=f.s.rep,wins=f.s.me.wins,total=f.E.sumPointsSnapshot().total,ledger=JSON.stringify(G.__D.moneyLog);
 const receipt=f.s.progress.lightOnboarding.receipt;
 assert.equal(G.OrdinaryHistory.forState(f.s).read().rows.length,0);
 assert.equal(f.hide().kind,'saved');
 const r=fresh("ordinary",f.store,name,f.clock()+1),R=r.Game;
 assert.equal(r.resume.kind,'ready');assert.equal(r.s.progress.lightOnboarding.historyVerified,false);
 assert.equal(R.Conflict.settleLightOnboarding().ok,false);
 assert.equal(R.OrdinaryWorld.repairLightOnboardingHistory().kind,'saved');
 assert.equal(r.s.progress.lightOnboarding.historyVerified,true);
 assert.equal(R.OrdinaryWorld.repairLightOnboardingHistory().kind,'saved');
 const exact=R.OrdinaryHistory.forState(r.s).read().rows;
 assert.equal(exact.length,1);assert.equal(exact[0].id,receipt.battleId);assert.equal(exact[0].npcName,'Райхан');assert.equal(exact[0].result,'win');assert.equal(JSON.stringify(exact[0].lines),JSON.stringify(receipt.lines));
 assert.equal(r.s.me.points,balance);assert.equal(r.s.rep,rep);assert.equal(r.s.me.wins,wins);assert.equal(r.E.sumPointsSnapshot().total,total);assert.equal(JSON.stringify(R.__D.moneyLog),ledger);
 console.log(tree+' LIGHT_OB_ARCHIVE_REPAIR_ONLY_PASS');
});

test('actual initial territory and both historical security action labels are enforced',()=>{
 const f=fresh("ordinary",undefined,"Fictional guard",1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,'saved');
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [e,v] of [['reply','hi'],['challenge',id],['attack',0],['defense',0]])assert.equal(W.advanceLightOnboarding(e,v).kind,'saved');
 assert.equal(G.OrdinaryTerritory.current(),'pond');
 for(const denied of ['call','battle']){
  G.SecurityPolicy={isActionBlocked:(_actor,action)=>action===denied};
  assert.equal(G.Conflict.settleLightOnboarding().ok,false);assert.equal(f.s.battles.length,0);assert.equal(f.s.me.points,10);
 }
 G.SecurityPolicy={isActionBlocked:()=>false};
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
});

test('deferred HTML boot dependencies for completed light-onboarding receipt and history recovery',()=>{
 const index=fs.readFileSync(new URL('../'+tree+'/index.html',import.meta.url),'utf8');
 const boot=index.indexOf('src="ui/ui-boot.js?');
 const tactical=index.indexOf('src="conflict/tactical-resolver.js?');
 const local=index.indexOf('src="conflict/local-draft-duel.js?');
 const history=index.indexOf('src="ui/ordinary-history.js?');
 assert.ok(boot>0&&tactical>0&&local>0&&history>0);
 assert.ok(tactical<boot&&local<boot&&history<boot,'deferred receipt validation and history repair dependencies must precede eager UI boot');
});

test('old eager boot ordering rejects completed receipt without modifying it; resolver before boot restores',()=>{
 const name='Fictional deferred-order proof',f=fresh('ordinary',undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
 assert.equal(W.beginLightOnboarding().kind,'saved');
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [e,v] of [['reply','hello'],['challenge',id],['attack',1],['defense',2]])assert.equal(W.advanceLightOnboarding(e,v).kind,'saved');
 assert.equal(G.Conflict.settleLightOnboarding().ok,true);
 G.UI.pushChat({id:'light-ob-v1:farewell',speakerId:id,name:'Райхан',text:'иди пока поищи себе неприятности',preserveText:true});
 assert.equal(W.closeLightOnboardingScene().kind,'saved');
 assert.equal(f.hide().kind,'saved');
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name),raw=f.store.get(key);
 const tooEarly=fresh('ordinary',new Map(f.store),name,f.clock()+1,false,true,true);
 assert.equal(tooEarly.resume.kind,'unavailable');assert.equal(tooEarly.store.get(key),raw);
 const good=fresh('ordinary',new Map(f.store),name,f.clock()+1,false,true);
 assert.equal(good.resume.kind,'ready');assert.equal(good.s.progress.lightOnboarding.sceneClosed,true);assert.equal(good.s.me.wins,1);
 assert.equal(good.s.battles.filter(b=>b.id===f.s.progress.lightOnboarding.battleId&&b.result==='win').length,1);
 console.log(tree+' LIGHT_OB_EAGER_BOOT_DEPENDENCY_REPRO_PASS');
});

test('R238 stale tab gets recovery reason and never pays or overwrites current owner',()=>{
 const name='Fictional two tabs',old=fresh("ordinary",undefined,name,1700000000000,false,true),G=old.Game,W=G.OrdinaryWorld;
 const id=G.LightOnboardingState.ID,key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",old.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 assert.equal(old.hide().kind,"saved");
 const current=fresh("ordinary",old.store,name,old.clock()+1);
 assert.equal(current.resume.kind,"ready");
 const before=current.store.get(key);
 assert.equal(W.lightOnboardingCanSettle(),false);
 assert.equal(W.lightOnboardingSettleStatus(),"checkpoint_conflict");
 const denied=G.Conflict.settleLightOnboarding();
 assert.equal(denied.ok,false);assert.equal(denied.reason,"checkpoint_conflict");
 assert.equal(old.s.battles.length,0);assert.equal(old.s.me.points,10);assert.equal(old.s.me.wins,0);assert.equal(current.store.get(key),before);
 assert.equal(current.Game.Conflict.settleLightOnboarding().ok,true);
 const battle=current.s.battles[0];
 assert.equal(current.s.me.points,11);assert.equal(current.s.me.wins,1);
 assert.equal(current.hide().kind,"saved");
 const reopened=fresh("ordinary",current.store,name,current.clock()+1);
 assert.equal(reopened.resume.kind,"ready");assert.equal(reopened.s.me.wins,1);
 assert.equal(reopened.Game.OrdinaryHistory.forState(reopened.s).read().rows.filter(x=>x.id===battle.id).length,1);
 console.log(tree+" R238_STALE_TAB_RECOVERY_REASON_PASS");
});

function mountTimedGuide(f){
 const timers=new Map();let uid=0,resumed=0;
 const app={hidden:false,hasAttribute:()=>false,setAttribute(){},removeAttribute(){}};
 const log={hidden:false,getClientRects:()=>[{}],getBoundingClientRect:()=>({width:500,height:500}),addEventListener(){}};
 const toggle={disabled:true};
 f.ctx.innerWidth=1000;f.Game.UI.isMobilePanelMode=()=>false;
 f.ctx.document={getElementById:id=>id==="app"?app:id==="chatLog"?log:id==="chatFocusToggle"?toggle:null};
 f.ctx.setTimeout=(fn,ms)=>{timers.set(++uid,{fn,ms,due:f.clock()+ms});return uid;};
 f.ctx.clearTimeout=id=>timers.delete(id);
 f.ctx.requestAnimationFrame=fn=>fn();
 f.Game.UI.renderChatSmart=()=>{};f.Game.UI.renderAll=()=>{};
 vm.runInContext(fs.readFileSync(new URL("../"+tree+"/ui/light-onboarding.js",import.meta.url),"utf8"),f.ctx,{filename:"light-onboarding.js"});
 const next=()=>{const [id,t]=[...timers.entries()].sort((a,b)=>a[1].due-b[1].due)[0];timers.delete(id);f.advance(t.due-f.clock());t.fn();return t.ms;};
 return {UI:f.Game.LightOnboardingUI,start:()=>f.Game.LightOnboardingUI.resume(()=>resumed++),next,timers,resumed:()=>resumed};
}
test('R238 NPC script rows have bounded independent randomized delays, reload resumes ordered queue and farewell closes once',()=>{
 const name="Fictional delayed guide",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 const guide=mountTimedGuide(f);
 f.random([0,0.999999,0.25,0.6],0.5);
 assert.equal(guide.start(),true);
 const ids=x=>x.s.chat.filter(m=>m.id?.startsWith("light-ob-v1:")).map(m=>m.id.slice(12));
 assert.equal(f.s.chat.length,0);
 assert.equal(guide.UI.handleReply("слишком рано"),true);assert.equal(f.s.progress.lightOnboarding.phase,"greeting");assert.equal(f.s.chat.length,0);
 assert.equal(guide.next(),800);
 assert.deepEqual(Array.from(ids(f)),["greeting"]);
 assert.equal(guide.next(),1800);
 assert.deepEqual(Array.from(ids(f)),["greeting","expand"]);
 assert.equal(guide.UI.handleReply("Привет"),true);
 assert.deepEqual(Array.from(ids(f)),["greeting","expand","reply"]);
 assert.equal(guide.UI.canChallenge(G.LightOnboardingState.ID),false);
 assert.ok(guide.next()>=800);
 assert.deepEqual(Array.from(ids(f)),["greeting","expand","reply","challenge"]);
 assert.equal(guide.UI.beginChallenge(G.LightOnboardingState.ID),true);
 assert.ok(guide.next()>=800);
 assert.deepEqual(Array.from(ids(f)),["greeting","expand","reply","challenge","explain1"]);
 assert.equal(f.hide().kind,"saved");
 const restored=fresh("ordinary",f.store,name,f.clock()+1);
 assert.equal(restored.resume.kind,"ready");
 const guide2=mountTimedGuide(restored),W2=restored.Game.OrdinaryWorld;
 assert.equal(guide2.start(),true);
 assert.equal(W2.advanceLightOnboarding("attack",2).kind,"saved");
 assert.equal(W2.advanceLightOnboarding("defense",0).kind,"saved");
 assert.equal(restored.Game.Conflict.settleLightOnboarding().ok,true);
 assert.equal(guide2.start(),true);
 assert.equal(restored.s.progress.lightOnboarding.sceneClosed,false);
 let n=0;while(guide2.timers.size&&n++<8){const ms=guide2.next();assert.ok(ms>=800&&ms<=1800);}
 assert.deepEqual(Array.from(ids(restored)),["greeting","expand","reply","challenge","explain1","explain2","explain3","explain4","explain5","farewell"]);
 assert.equal(restored.s.progress.lightOnboarding.sceneClosed,true);
 assert.equal(restored.s.me.points,11);assert.equal(restored.s.me.wins,1);assert.equal(guide2.resumed(),1);
 assert.equal(restored.Game.Conflict.settleLightOnboarding().ok,false);
 console.log(tree+" R238_DELAYED_GUIDE_DURABLE_ORDER_PASS");
});

test('R238 unexpected resolver exception after creation only allows recovery; no second fee or durable partial world',()=>{
 const name="Fictional post-create exception",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",G.LightOnboardingState.ID],["attack",1],["defense",0]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name),before=f.store.get(key),original=G.LocalDraftDuel;
 G.LocalDraftDuel={...original,reveal(...args){if(f.s.battles.length)throw Error("fixture: resolver failure after start");return original.reveal(...args);}};
 const result=G.Conflict.settleLightOnboarding();
 assert.equal(result.ok,false);assert.equal(result.reason,"training_settlement_exception");assert.equal(result.requiresRecovery,true);
 assert.equal(f.s.battles.length,1);assert.equal(f.s.me.points,9);
 const id=f.s.battles[0].id;assert.equal(G.__D.moneyLogByBattle[id].filter(x=>x.reason==="battle_entry").length,1);
 assert.equal(f.store.get(key),before);
 assert.equal(G.Conflict.settleLightOnboarding().ok,false);assert.equal(f.s.battles.length,1);assert.equal(f.s.me.points,9);
 assert.equal(f.hide().kind,"pending");assert.equal(f.store.get(key),before);
 const reboot=fresh("ordinary",f.store,name,f.clock()+1);assert.equal(reboot.resume.kind,"recovery");
 assert.equal(reboot.Game.OrdinaryWorld.recoverLastConfirmed().kind,"saved");
 const recovered=fresh("ordinary",f.store,name,f.clock()+2);assert.equal(recovered.resume.kind,"ready");assert.equal(recovered.s.me.points,10);assert.equal(recovered.s.battles.length,0);
 assert.equal(recovered.Game.Conflict.settleLightOnboarding().ok,true);assert.equal(recovered.s.me.points,11);assert.equal(recovered.s.me.wins,1);
 console.log(tree+" R238_POST_CREATE_EXCEPTION_RECOVERY_PASS");
});

test('R238 ten-second reminder is atomic with its row and never queued after player reply',()=>{
 const name="Fictional reminder timing",f=fresh("ordinary",undefined,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld;
 assert.equal(W.beginLightOnboarding().kind,"saved");
 const guide=mountTimedGuide(f);guide.start();guide.next();guide.next();
 const key="AsyncScene_ordinary_world_v1:"+encodeURIComponent(name);
 guide.next();
 const saved=JSON.parse(f.store.get(key)).checkpoint.state;
 assert.equal(saved.progress.lightOnboarding.reminded,true);
 assert.equal(saved.chat.filter(x=>x.id==="light-ob-v1:reminder").length,1);
 assert.equal(guide.UI.handleReply("Привет"),true);guide.next();
 const ids=f.s.chat.filter(x=>x.id?.startsWith("light-ob-v1:")).map(x=>x.id.slice(12));
 assert.deepEqual(Array.from(ids),["greeting","expand","reminder","reply","challenge"]);
 const f2=fresh("ordinary",undefined,"Fictional reply before reminder",1700000000000,false,true);
 assert.equal(f2.Game.OrdinaryWorld.beginLightOnboarding().kind,"saved");
 const guide2=mountTimedGuide(f2);guide2.start();guide2.next();guide2.next();
 assert.equal(guide2.UI.handleReply("Привет"),true);guide2.next();
 assert.equal(guide2.timers.size,0);
 assert.equal(f2.s.progress.lightOnboarding.reminded,false);
 assert.equal(f2.s.chat.some(x=>x.id==="light-ob-v1:reminder"),false);
 console.log(tree+" R238_REMINDER_ORDER_PASS");
});

function loadLegacyOnboarding(f){
 f.ctx.document={getElementById:()=>null,addEventListener(){},querySelector:()=>null};
 vm.runInContext(fs.readFileSync(new URL("../"+tree+"/ui/ui-stage7-first-experience.js",import.meta.url),"utf8"),f.ctx,{filename:"actual-legacy-controller.js"});
}
const legacySnapshot=unlocked=>JSON.stringify({schemaVersion:2,onboardingFlowVersion:3,scenarioId:"first_experience_personal_conflict_v1",stateId:unlocked?"main_unlocked":"accusation",onboardingUnlocked:unlocked,preludeComplete:false,shownMessageIds:[]});
test("R241 a retained unclaimed legacy checkpoint does not disable the new guide or ordinary territory/inline guard",()=>{
 const key="AsyncScene_first_experience_v1";
 for(const scenario of ["absent","unfinished","finished"]){
  const name="Fictional legacy isolation "+scenario,store=new Map();
  if(scenario!=="absent")store.set(key,legacySnapshot(scenario==="finished"));
  const f=fresh("ordinary",store,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld,id=G.LightOnboardingState.ID;
  loadLegacyOnboarding(f);
  const prior=store.get(key)??null;
  assert.equal(G.Stage7FirstExperience.isPending(),scenario==="unfinished");
  assert.equal(G.Stage7FirstExperience.isActivePending(),false);
  assert.equal(G.Stage715Demo.isActive(),false);
  const red=Object.values(f.s.players).find(x=>x.npc===true&&x.role==="crowd"&&G.Data.allowedColorsByInfluence(x.influence,x.role)?.[0]==="r");
  assert.ok(red);assert.equal(G.OrdinaryTerritory.checkPersonal(red.id,"player",true).ok,false);
  assert.equal(f.resume.kind,"missing");assert.equal(W.beginLightOnboarding().kind,"saved");
  assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
  for(const [event,value] of [["reply","hi"],["challenge",id],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
  assert.equal(G.Conflict.settleLightOnboarding().ok,true);assert.equal(f.s.me.points,11);assert.equal(f.s.me.wins,1);
  G.UI.pushChat({id:"light-ob-v1:farewell",name:"Райхан",text:"пока",speakerId:id,sourceTag:"light_onboarding"});
  assert.equal(W.closeLightOnboardingScene().kind,"saved");
  const weak=Object.values(f.s.players).find(x=>x.npc===true&&x.role==="crowd"&&G.Data.allowedColorsByInfluence(x.influence,x.role)?.[0]==="y");
  assert.ok(weak);
  // Exact UI eligibility helper, native ordinary API/core and actual territory.
  const uiSource=fs.readFileSync(new URL("../"+tree+"/ui/ui-battles.js",import.meta.url),"utf8");
  const a=uiSource.indexOf("  function isEligibleInviteTarget("),b=uiSource.indexOf("  function startInviteTarget(",a);assert.ok(a>=0&&b>a);
  const eligible=vm.runInContext("(function(){const S=Game.__S,UI=Game.UI;"+uiSource.slice(a,b)+"return getOrdinaryNpcChatInviteTarget;})()",f.ctx);
  assert.equal(eligible(weak.id)?.id,weak.id);
  const next=G.Conflict.startWith(weak.id,{inlineDraftExchange:true});
  assert.equal(next.ok,true,JSON.stringify(next));assert.equal(next.battle.localDraftMode,"two-role-v1");
  assert.ok(next.battle.localDraftNpcMoves);assert.equal(store.get(key)??null,prior);
 }
 console.log(tree+" R241_RETAINED_LEGACY_ORDINARY_BOUNDARY_PASS");
});
test("R241 missing newer legacy API keeps previous conservative guard and no debit",()=>{
 const key="AsyncScene_first_experience_v1",name="Fictional mixed cached legacy API",store=new Map([[key,legacySnapshot(false)]]);
 const f=fresh("ordinary",store,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld;
 loadLegacyOnboarding(f);G.Stage7FirstExperience={isPending:G.Stage7FirstExperience.isPending};
 assert.equal(G.Stage7FirstExperience.isPending(),true);assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",G.LightOnboardingState.ID],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 const before=store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name)),old=store.get(key);
 const result=G.Conflict.settleLightOnboarding();assert.equal(result.ok,false);assert.equal(result.reason,"training_legacy_pending");
 assert.equal(f.s.me.points,10);assert.equal(f.s.battles.length,0);assert.equal(store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name)),before);assert.equal(store.get(key),old);
 console.log(tree+" R241_LEGACY_CACHED_FALLBACK_PASS");
});
test("R241 actually claimed legacy controller remains protected and no current-guide debit occurs",()=>{
 const key="AsyncScene_first_experience_v1",name="Fictional claimed legacy",store=new Map([[key,legacySnapshot(false)]]);
 const f=fresh("ordinary",store,name,1700000000000,false,true),G=f.Game,W=G.OrdinaryWorld;
 loadLegacyOnboarding(f);
 assert.equal(W.beginLightOnboarding().kind,"saved");
 assert.equal(W.advanceLightOnboarding("chatExpanded",f.clock()).kind,"saved");
 for(const [event,value] of [["reply","hi"],["challenge",G.LightOnboardingState.ID],["attack",1],["defense",2]])assert.equal(W.advanceLightOnboarding(event,value).kind,"saved");
 const legacy=G.Stage7FirstExperience;
 const claim=legacy.claimResume({state:{players:{},me:{points:10}},UI:{requestRenderAll(){}},playerName:"Fictional legacy",startNormalWorld(){}});
 assert.equal(claim.claimed,true);assert.equal(legacy.isPending(),true);assert.equal(legacy.isActivePending(),true);
 const before=store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name)),old=store.get(key);
 const result=G.Conflict.settleLightOnboarding();assert.equal(result.ok,false);assert.equal(result.reason,"training_legacy_pending");
 assert.equal(f.s.me.points,10);assert.equal(f.s.battles.length,0);assert.equal(store.get("AsyncScene_ordinary_world_v1:"+encodeURIComponent(name)),before);assert.equal(store.get(key),old);
 legacy.destroy();assert.equal(legacy.isActivePending(),false);assert.equal(legacy.isPending(),true);
 console.log(tree+" R241_ACTIVE_LEGACY_GUARD_PASS");
});
