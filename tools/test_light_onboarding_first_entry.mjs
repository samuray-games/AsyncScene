import fs from 'node:fs';import vm from 'node:vm';import test from 'node:test';import assert from 'node:assert/strict';
const tree=process.env.POLEMIA_TEST_TREE||'docs';assert.ok(['docs','AsyncScene/Web'].includes(tree));
const rel={'ordinary-territory.js':'ordinary-territory.js','light-onboarding-state.js':'conflict/light-onboarding-state.js','light-onboarding-tactics.js':'conflict/light-onboarding-tactics.js','state.js':'state.js','util.js':'util.js','data.js':'data.js','npcs.js':'npcs.js','events.js':'events.js','ui-loops.js':'ui/ui-loops.js','ui-core.js':'ui/ui-core.js','local-draft-duel.js':'conflict/local-draft-duel.js','ordinary-history.js':'ui/ordinary-history.js','ordinary-world.js':'ordinary-world.js','tactical-resolver.js':'conflict/tactical-resolver.js','tactical-lifecycle.js':'conflict/tactical-lifecycle.js','conflict-core.js':'conflict/conflict-core.js','conflict-economy.js':'conflict/conflict-economy.js','social-config.js':'social/social-config.js'};
const read=n=>fs.readFileSync(new URL('../'+tree+'/'+rel[n],import.meta.url),'utf8');
function fresh(mode="ordinary", existingStore, name="Fictional player", initialClock=1700000000000, failApply=false, earlyRoster=false, lateResolver=false){let clock=initialClock,q=[],fallback=0.5;class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock]))}static now(){return clock;}}
 const math=Object.create(Math);math.random=()=>q.length?q.shift():fallback;const listeners=new Map();
 const Game={},store=existingStore||new Map(mode==="signed"?[["asynchronia.socialBattles.v1",JSON.stringify({enabled:true,apiOrigin:"http://127.0.0.1:4321"})]]:[]),ctx={Game,addEventListener:(name,fn)=>listeners.set(name,fn),location:{origin:"http://127.0.0.1:1234",hostname:"127.0.0.1",pathname:"/AsyncScene/"},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date:FixtureDate,Math:math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};ctx.window=ctx;vm.createContext(ctx);
 for(const n of ['util.js','social-config.js','ordinary-world.js','data.js','light-onboarding-state.js','light-onboarding-tactics.js','state.js','npcs.js','ordinary-territory.js','local-draft-duel.js','conflict-core.js','conflict-economy.js','events.js','tactical-resolver.js','tactical-lifecycle.js','ordinary-history.js']) {if(lateResolver&&n==='tactical-resolver.js')continue;let source=read(n);if(failApply&&n==="conflict-economy.js"){const needle='const S=Game.__S;if(S?.isStarted||S?.flags?.started)throw Error("ordinary economy restore after start");';assert.equal(source.split(needle).length,2);source=source.replace(needle,needle+'throw Error("fictional second owner failure");');}vm.runInContext(source,ctx,{filename:n});}
 vm.runInContext(fs.readFileSync(new URL('../'+tree+'/conflict/conflict-api.js',import.meta.url),'utf8'),ctx,{filename:'conflict-api.js'});
 const s=Game.__S;Game.UI={S:s,requestRenderAll(){}};let resume=null;
 const u=read('ui-core.js'),a=u.indexOf('  function pushChat({ name, text'),b=u.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>"12:00";const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+u.slice(a,b)+'})()',ctx,{filename:'exact-ui-pushChat-seam.js'});
 // The existing scheduler invocation is exposed only to simulate one timer tick;
 // no interception of its pair selection, canonical branch, effects or crowd.
 const loops=read('ui-loops.js').replace('    if (Game.__DEV && typeof Game.__DEV === "object") {','    UI.__fixtureRunEvent = runNpcEventOnce;\n    if (Game.__DEV && typeof Game.__DEV === "object") {');vm.runInContext(loops,ctx,{filename:'ui-loops.js'});
 return {Game,s,store,ctx,resume,hide:(persisted=false)=>listeners.get("pagehide")?.({persisted}),E:Game._ConflictEconomy,A:Game.__A,clock:()=>clock,advance(dt){clock+=dt;},random(values,otherwise=0.5){q=[...values];fallback=otherwise;}};
}


const bootSource=fs.readFileSync(new URL('../'+tree+'/ui/ui-boot.js',import.meta.url),'utf8');
const nicknameSource=bootSource.slice(bootSource.indexOf('  const DEFAULT_NICKNAME_KEY'),bootSource.indexOf('  // Boot must run only'));
const directSource=bootSource.slice(bootSource.indexOf('  function startDirectGameEntry(UI,'),bootSource.indexOf('  function installOnboardingDevHooks(UI)'));
const configuredSource=bootSource.slice(bootSource.indexOf('  function startConfiguredGameAtBoot(UI)'),bootSource.indexOf('  function boot(UI)'));
const profileSource=bootSource.slice(bootSource.indexOf('  function applyUiProfileBeforeEnter(UI,'),bootSource.indexOf('  function persistFirstUiProfileSelection(UI,'));
const birthSource=bootSource.slice(bootSource.indexOf('  function readBirthYearProfileValue()'),bootSource.indexOf('  const DEFAULT_MILLENNIAL_BIRTH_YEAR'));
const NICK="AsyncScene_direct_default_nickname_v1",KEY="AsyncScene_ordinary_world_v1:",INTENT="AsyncScene_light_ob_new_identity_v1";
function boot(store,failNth=0,failKey=null,{confirm=true,name="Fictional_form_player",year="05"}={}){
 const f=fresh("ordinary",store);let writes=0,formShown=0,contentApplied=0,error="";
 const set=f.ctx.localStorage.setItem;
 f.ctx.localStorage.setItem=(k,v)=>{if(k===failKey||(k.startsWith(KEY)&&++writes===failNth))throw Error("fictional write failure");set(k,v);};
 const input={value:name,setCustomValidity:v=>{error=v;},reportValidity(){}};
 f.ctx.document={getElementById(id){return id==="nameInput"?input:id==="startBirthYearPicker"?{getAttribute:()=>year}:null;}};
 f.Game.UI.startLoops=()=>{f.loops=(f.loops||0)+1;};
 f.Game.UI.renderAll=()=>{};
 f.Game.LightOnboardingUI={resume:()=>!!f.s.progress.lightOnboarding};
 Object.assign(f.ctx,{fixtureShow:()=>formShown++,fixtureContent:()=>contentApplied++});
 vm.runInContext('(function(){const DIRECT_GAME_ENTRY_ENABLED=true;let directGameEntryStarted=false,directGameEntryLoopsStarted=false;const getAuthorizedStateTargets=UI=>[UI.S],markBootDiag=()=>{},ensureStartScreenHidden=()=>{},syncUiTextModeFromUiProfile=()=>{},ensureStartScreenVisible=fixtureShow,applyStartScreenContent=fixtureContent;'+nicknameSource+birthSource+profileSource+directSource+configuredSource+'window.__boot=()=>startDirectGameEntry(Game.UI);window.__dispatch=()=>startConfiguredGameAtBoot(Game.UI);window.__confirm=()=>confirmConfiguredStart(Game.UI);window.__needsForm=()=>newLocalStartFormRequired(Game.UI);})()',f.ctx);
 const needs=f.ctx.__needsForm();
 let started=false;
 if(needs){
  assert.equal(f.ctx.__boot(),false,"ordinary first start is not authorized until explicit form confirmation");
  assert.equal(f.ctx.__dispatch(),true);assert.equal(formShown,1);assert.equal(contentApplied,1);
  assert.notEqual(f.s.flags.started,true);assert.equal(store.has(NICK),false);assert.equal(store.has(INTENT),false);assert.equal(writes,0);
  if(confirm)started=f.ctx.__confirm();
 }else started=f.ctx.__boot();
 return {...f,started,writes,formShown,error};
}
test('exact boot seam preserves first tutorial intent after interruptions',()=>{
 const normal=boot(new Map());
 assert.equal(normal.started,true);assert.equal(normal.s.progress.lightOnboarding.phase,"greeting");
 const one=boot(new Map(),1);
 assert.equal(one.started,false);assert.ok(one.store.get(NICK));
 assert.equal(one.store.has(KEY+encodeURIComponent(one.store.get(NICK))),false);
 const afterOne=boot(one.store);
 assert.equal(afterOne.started,true);assert.equal(afterOne.s.progress.lightOnboarding.phase,"greeting");assert.equal(afterOne.s.me.points,10);
 console.log(tree+" LIGHT_OB_FIRST_NICKNAME_INTERRUPTION_NATIVE_PASS");
 const two=boot(new Map(),2);
 assert.equal(two.started,false);assert.equal(two.s.progress.lightOnboarding,undefined);
 const raw=JSON.parse(two.store.get(KEY+encodeURIComponent(two.store.get(NICK))));
 assert.equal(raw.dirty,true);assert.equal(raw.checkpoint,null);
 assert.equal(two.hide().kind,"pending");
 assert.equal(JSON.parse(two.store.get(KEY+encodeURIComponent(two.store.get(NICK)))).checkpoint,null);
 const blocked=boot(two.store);
 assert.equal(blocked.started,false);
 assert.equal(blocked.Game.OrdinaryWorld.startEmptyInterruptedWorld().kind,"saved");
 const afterTwo=boot(two.store);
 assert.equal(afterTwo.started,true);assert.equal(afterTwo.s.progress.lightOnboarding.phase,"greeting");
 assert.equal(afterTwo.s.me.points,10);
 console.log(tree+" LIGHT_OB_EMPTY_INTERRUPTED_RECOVERY_NATIVE_PASS");
 const old=boot(new Map([[NICK,"Existing_test_player"]]));
 assert.equal(old.started,true);assert.equal(old.s.progress.lightOnboarding,undefined);
 console.log(tree+" LIGHT_OB_OLD_NICKNAME_BYPASS_NATIVE_PASS");
});

test("intent and nickname storage failure, exact stale marker, old world",()=>{
 const INTENT="AsyncScene_light_ob_new_identity_v1";
 const markerFail=boot(new Map(),0,INTENT);
 assert.equal(markerFail.started,false);assert.equal(markerFail.store.has(NICK),false);assert.equal(markerFail.store.has(INTENT),false);
 const nickFail=boot(new Map(),0,NICK);
 assert.equal(nickFail.started,false);assert.equal(nickFail.store.has(NICK),false);assert.ok(nickFail.store.get(INTENT));
 const retry=boot(nickFail.store);
 assert.equal(retry.started,true);assert.equal(retry.s.progress.lightOnboarding.phase,"greeting");assert.equal(retry.store.has(INTENT),false);
 assert.equal(retry.hide().kind,"saved");
 const resumed=boot(retry.store);
 assert.equal(resumed.started,true);assert.equal(resumed.s.progress.lightOnboarding.phase,"greeting");assert.equal(resumed.s.me.points,10);
 const different=boot(new Map([[NICK,"Existing_test_player"],[INTENT,"Another_test_player"]]));
 assert.equal(different.started,true);assert.equal(different.s.progress.lightOnboarding,undefined);assert.equal(different.store.get(INTENT),"Another_test_player");
 assert.equal(different.hide().kind,"saved");
 const old=boot(different.store);
 assert.equal(old.started,true);assert.equal(old.s.progress.lightOnboarding,undefined);assert.equal(old.s.me.points,10);
 console.log(tree+" LIGHT_OB_FIRST_IDENTITY_STORAGE_NATIVE_PASS");
});

test("explicit first form persists nickname and supported style, not birth digits; returning and interrupted profiles do not show it",()=>{
 const freshStore=new Map(),closed=boot(freshStore,0,null,{confirm:false});
 assert.equal(closed.formShown,1);assert.equal(closed.started,false);assert.equal(freshStore.size,0);
 const invalid=boot(new Map(),0,null,{name:"bad name"});assert.equal(invalid.started,false);assert.ok(invalid.error);assert.equal(invalid.store.has(NICK),false);
 const name="Fictional_form_player",style="zoomer",one=boot(new Map(),0,NICK,{name,year:"05"});
 assert.equal(one.started,false);assert.deepEqual(JSON.parse(one.store.get(INTENT)),{name,uiProfile:style});
 assert.equal(one.store.has(NICK),false);
 const resumed=boot(one.store,0,null,{name:"Different_name",year:"88",confirm:false});
 assert.equal(resumed.started,true);assert.equal(resumed.formShown,0);assert.equal(resumed.s.me.name,name);assert.equal(resumed.s.save.uiProfile,style);assert.equal(resumed.Game.Data.getUiProfile(),style);
 assert.equal(resumed.store.has(INTENT),false);assert.equal(resumed.hide().kind,"saved");
 const checkpoint=JSON.parse(resumed.store.get(KEY+encodeURIComponent(name))).checkpoint;
 assert.equal(checkpoint.state.uiProfile,style);assert.equal(Object.keys(checkpoint.state).some(k=>/birth|year/i.test(k)),false);
 assert.equal(JSON.stringify(checkpoint.state).includes('"birthYear"'),false);
 const reopened=boot(resumed.store,0,null,{name:"Different_name",year:"88",confirm:false});
 assert.equal(reopened.started,true);assert.equal(reopened.formShown,0);assert.equal(reopened.s.me.name,name);assert.equal(reopened.s.save.uiProfile,style);assert.equal(reopened.Game.Data.getUiProfile(),style);
 const legacy=boot(new Map([[INTENT,"Legacy_pending_name"]]),0,null,{confirm:false});
 assert.equal(legacy.started,true);assert.equal(legacy.formShown,0);assert.equal(legacy.s.me.name,"Legacy_pending_name");assert.equal(legacy.s.progress.lightOnboarding.phase,"greeting");
 assert.equal(legacy.store.has(INTENT),false);
 const generated=boot(new Map(),0,null,{name:"",year:"90"});assert.equal(generated.started,true);assert.ok(generated.store.get(NICK));assert.equal(generated.s.progress.lightOnboarding.phase,"greeting");
 const orphanName="Fictional_orphan",old=boot(new Map([[NICK,orphanName]]));assert.equal(old.hide().kind,"saved");old.store.delete(NICK);
 const orphan=boot(old.store,0,null,{name:orphanName});assert.equal(orphan.started,true);assert.equal(orphan.s.me.name,orphanName);assert.equal(orphan.s.progress.lightOnboarding,undefined);assert.equal(orphan.store.has(INTENT),false);
 console.log(tree+" LIGHT_OB_EXPLICIT_FORM_STYLE_NATIVE_PASS");
});
