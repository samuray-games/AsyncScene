import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import vm from "node:vm";
import test from "node:test";
const repo=resolve(new URL("..",import.meta.url).pathname);
const copy=(v)=>JSON.parse(JSON.stringify(v));
const nick="AsyncScene_direct_default_nickname_v1", profile="Fixture", key="AsyncScene_ordinary_world_v1:"+profile;
function setup(tree,storage=new Map([[nick,profile]])){
 const events=new Map(),root={children:[],insertBefore(node){this.children.push(node);node.parentNode=this;}};
 function node(){return {children:[],textContent:"",style:{},classList:{toggle(){}},listeners:{},setAttribute(){},addEventListener(n,fn){this.listeners[n]=fn;},click(){this.listeners.click?.({stopPropagation(){}});},append(...items){this.children.push(...items);for(const item of items)item.parentNode=this;},remove(){this.parentNode.children=this.parentNode.children.filter(x=>x!==this);}}}
 const header=node();header.id="chatHeader";root.insertBefore(header);const dmHeader=node();dmHeader.id="dmHeader";root.insertBefore(dmHeader);const dmLog=node();dmLog.id="dmLog";root.insertBefore(dmLog);const empty=node();empty.id="mobileDmEmpty";const label=node();label.id="mobileDmEmptyLabel";empty.append(label);root.insertBefore(empty);
 const walk=(n,id)=>n.id===id?n:n.children?.map(x=>walk(x,id)).find(Boolean);
 const document={getElementById:id=>walk(root,id),createElement:node};
 const s={flags:{started:false},me:{name:profile,points:12,wins:1,influence:0},rep:2,progress:{lightOnboarding:{sceneClosed:true,battleId:"fixture-guide-settlement",reminderAt:10000}},players:{npc:{id:"npc",npc:true,role:"crowd"},npc2:{id:"npc2",npc:true,role:"crowd"},guide:{id:"guide",npc:true,role:"crowd"},villain:{npc:true,role:"villain"}},battles:[],events:[]};
 let reason="FLAG_OFF",blocked=false,failWrite=false,moneySnapshot=null;
 const Game={__S:s,SocialConfig:{read:()=>({reason,enabled:reason!=="FLAG_OFF"})},LightOnboardingState:{ID:"guide"},_ConflictEconomy:{sumPointsSnapshot:()=>({total:12})}};
 const window={Game,document,localStorage:{getItem:k=>storage.get(k)??null,setItem(k,v){if(failWrite)throw Error("write failed");storage.set(k,v);},removeItem:k=>storage.delete(k)},addEventListener:(n,f)=>events.set(n,f),location:{reload(){throw Error("unexpected reload");}}};
 const sandbox=vm.createContext({window});
 for(const f of ["ordinary-world.js","ui/mini-onboarding.js"])vm.runInContext(readFileSync(resolve(repo,tree,f),"utf8"),sandbox,{filename:f});
 Game.OrdinaryWorld.register("state",{capture:()=>blocked?null:copy({progress:s.progress,me:s.me,rep:s.rep,...(moneySnapshot?{players:s.players,battles:s.battles}:{})}),prepare:r=>r?.me?.name===profile?{total:12,apply(){s.progress=copy(r.progress);s.me=copy(r.me);s.rep=r.rep;}}:null});
 Game.OrdinaryWorld.register("economy",{capture:()=>moneySnapshot||{},prepare:r=>r?{total:0,apply(){}}:null});
 const resumed=Game.OrdinaryWorld.resumeAtBoot(profile).kind;
 assert.ok(["missing","ready"].includes(resumed),resumed);
 assert.equal(Game.OrdinaryWorld.beginSession(profile).kind,"saved");
 s.flags.started=true;
 return {Game,s,document,storage,resumed,reason:v=>reason=v,blocked:v=>blocked=v,failWrite:v=>failWrite=v,money:v=>moneySnapshot=v,close:()=>events.get("pagehide")({persisted:false}),saved:()=>JSON.parse(storage.get(key)).checkpoint?.state?.progress?.miniOnboarding,notice:()=>document.getElementById("miniObNoticeText")?.textContent};
}
function battle(f,id="b",other="npc"){const b={id,opponentId:other,localDraftMode:"two-role-v1",finished:false,resolved:false};f.s.battles.push(b);f.Game.MiniOnboarding.noteBattleStart(b);return b;}
function finish(b,result){Object.assign(b,{finished:true,resolved:true,status:"finished",result});return b;}
for(const tree of ["docs","AsyncScene/Web"]){
 test(tree+" first real dispute win, lose and draw once, without changing stats",()=>{
  for(const result of ["win","lose","draw"]){const f=setup(tree),before=copy(f.s.me);
   const b=battle(f);assert.equal(f.Game.MiniOnboarding.stageBattleResult(b),false);
   finish(b,result);assert.equal(f.Game.MiniOnboarding.stageBattleResult(b),true);
   assert.equal(f.notice(),undefined);assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,"saved");
   assert.equal(f.saved().learned.firstBattle,result);assert.ok(f.notice());
   const msg=f.notice();assert.equal(f.Game.MiniOnboarding.stageBattleResult(b),false);
   f.Game.OrdinaryWorld.captureConfirmed();assert.equal(f.notice(),msg);assert.deepEqual(f.s.me,before);assert.equal(f.s.rep,2);
   f.close();const reboot=setup(tree,f.storage);assert.equal(reboot.resumed,"ready");
   assert.equal(reboot.Game.MiniOnboarding.observe("firstBattle",result),false);assert.equal(reboot.notice(),undefined);
  }
 });
 test(tree+" direct money copy is scoped to the actual confirmed result and acknowledged once",()=>{
  const f=setup(tree),W=f.Game.OrdinaryWorld,M=f.Game.MiniOnboarding;
  const b=battle(f,"direct");Object.assign(b,{fromThem:false,localDraftExchange:{verdict:"win"}});
  f.money({byBattle:{direct:[0,1]},journal:[{battleId:"direct",sourceId:"me",targetId:"sink",reason:"battle_entry",amount:1},{battleId:"direct",sourceId:"npc",targetId:"me",reason:"battle_win_take",amount:2,currency:"points"}]});
  finish(b,"win");assert.equal(M.stageBattleResult(b),true);
  assert.equal(f.notice(),undefined);assert.equal(W.miniSavedFirstBattleMoney(),null);
  f.failWrite(true);assert.equal(W.captureConfirmed().kind,"unavailable");assert.equal(W.miniSavedFirstBattleMoney(),null);assert.equal(f.notice(),undefined);
  f.failWrite(false);assert.equal(W.captureConfirmed().kind,"saved");assert.ok(f.notice().includes("За вызов списано: 1 Ⓔ. За победу получено: 2 Ⓔ."));
  assert.equal(f.saved().firstBattleProof.battleId,"direct");
  const btn=f.document.getElementById("miniObNotice").children[1];btn.click();assert.equal(f.notice(),undefined);
  M.renderSavedLessons();assert.equal(f.notice(),undefined);
 });
 test(tree+" crowd receipt labels are distinct and direct receipt is refused",()=>{
  const f=setup(tree),W=f.Game.OrdinaryWorld,M=f.Game.MiniOnboarding;
  const b=battle(f,"crowd-proof");Object.assign(b,{fromThem:false,localDraftExchange:{verdict:"draw"},wasDraw:true,crowd:{ordinaryLocalBallot:true,decided:true,votesA:2,votesB:5,voters:{a:"a",b:"a",c:"b",d:"b",e:"b",f:"b",g:"b"},votersIds:["a","b","c","d","e","f","g"]}});
  for(const id of b.crowd.votersIds)f.s.players[id]={id,npc:true,role:"crowd"};
  f.money({byBattle:{"crowd-proof":[0,1,2,3]},journal:[
   {battleId:"crowd-proof",sourceId:"me",targetId:"sink",reason:"battle_entry",amount:1},
   {battleId:"crowd-proof",sourceId:"me",targetId:"npc",reason:"battle_win_take",amount:2,currency:"points"},
   {battleId:"crowd-proof",sourceId:"me",targetId:"npc",reason:"crowd_vote_loser_penalty",amount:2,currency:"points"},
   {battleId:"crowd-proof",sourceId:"crowd:crowd-proof",targetId:"me",reason:"crowd_vote_remainder_split_attacker",amount:1}]});
  finish(b,"lose");assert.equal(M.stageBattleResult(b),true);
  assert.equal(W.miniSavedFirstBattleCrowdMoney(),null);assert.equal(f.notice(),undefined);
  assert.equal(W.captureConfirmed().kind,"saved");
  assert.equal(W.miniSavedFirstBattleMoney(),null);assert.ok(f.notice().includes("Штраф по решению толпы списан: 2 Ⓔ."));
  assert.ok(f.notice().includes("Из остатка голосов получено: 1 Ⓔ."));
  f.document.getElementById("miniObNotice").children[1].click();M.renderSavedLessons();assert.equal(f.notice(),undefined);
 });
 test(tree+" no fake battle or tutorial/signed/special role or nonterminal result",()=>{
  const f=setup(tree);const M=f.Game.MiniOnboarding;
  assert.equal(M.stageBattleResult(finish({id:"unknown",opponentId:"npc",localDraftMode:"two-role-v1"},"win")),false);
  assert.equal(M.stageBattleResult(finish(battle(f,"guide","guide"),"win")),false);
  assert.equal(M.stageBattleResult(finish(battle(f,"villain","villain"),"win")),false);
  const b=battle(f);b.localDraftMode="demo";assert.equal(M.stageBattleResult(finish(b,"win")),false);
  f.reason("FLAG_ON");assert.equal(M.observe("sticker"),false);f.reason("FLAG_OFF");
  f.Game.OrdinaryProgressMode="server-owned";assert.equal(M.observe("sticker"),false);delete f.Game.OrdinaryProgressMode;
  f.s.flags.stage715Demo=true;assert.equal(M.observe("sticker"),false);f.s.flags.stage715Demo=false;
  f.s.progress.lightOnboarding.sceneClosed=false;assert.equal(M.observe("sticker"),false);
  assert.equal(f.s.progress.miniOnboarding,undefined);assert.equal(f.notice(),undefined);
 });
 test(tree+" pending native checkpoint and failed storage never present a lesson before save",()=>{
  const f=setup(tree);const M=f.Game.MiniOnboarding;
  f.blocked(true);assert.equal(M.observe("privateChat"),true);assert.equal(f.Game.OrdinaryWorld.captureStatus().kind,"pending");
  assert.equal(f.saved(),undefined);assert.equal(f.notice(),undefined);
  f.blocked(false);f.failWrite(true);assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,"unavailable");
  assert.equal(f.notice(),undefined);assert.equal(f.saved(),undefined);
  f.failWrite(false);assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,"saved");
  assert.equal(f.saved().learned.privateChat,true);const msg=f.notice();assert.ok(msg.includes("Личка"));
  assert.equal(M.observe("privateChat"),false);assert.equal(f.notice(),msg);
  assert.equal(M.observe("sticker"),true);assert.ok(f.notice().includes("Стикеры"));assert.equal(f.saved().learned.sticker,true);
 });
 test(tree+" independent typed lessons and malformed data fail closed",()=>{
  const f=setup(tree);const M=f.Game.MiniOnboarding;
  assert.equal(M.observe("unknown"),false);assert.equal(M.observe("colorR",false),false);
  for(const k of ["privateChat","sticker","authored","crowdParticipant","crowdViewer","colorY","colorO","colorR"])assert.equal(M.observe(k),true,k);
  assert.equal(Object.keys(f.saved().learned).length,8);assert.equal(f.saved().learned.firstBattle,undefined);
  assert.equal(M.validRecord({version:1,learned:{fake:true}}),false);
  f.s.progress.miniOnboarding={version:1,learned:{fake:true}};
  assert.equal(M.observe("firstBattle","win"),false);
 });
 test(tree+" revealed actual opponent rank and authored battle text only",()=>{
  const f=setup(tree),b=battle(f);
  assert.equal(f.Game.MiniOnboarding.noteRevealed(b),false);assert.equal(f.saved(),undefined);
  b.localDraftExchange={actorRanks:{me:"y",npc:"o"},authoredText:true};
  f.blocked(true);assert.equal(f.Game.MiniOnboarding.noteRevealed(b),true);assert.equal(f.notice(),undefined);
  assert.equal(f.Game.MiniOnboarding.noteRevealed(b),false);f.blocked(false);
  f.Game.OrdinaryWorld.captureConfirmed();assert.equal(f.saved().learned.colorO,true);assert.equal(f.saved().learned.authored,true);assert.equal(f.saved().learned.colorY,undefined);
  assert.ok(f.notice().includes("Оранжевый"));assert.ok(f.notice().includes("Судьи"));
 });
 test(tree+" authored editor cue is optional, confirmed-world scoped and separate from completion",()=>{
  const f=setup(tree),M=f.Game.MiniOnboarding;
  assert.equal(M.authoredCueAvailable(battle(f,"before-confirm")),false);
  f.s.battles=[];assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,"saved");
  const b=battle(f);assert.equal(M.authoredCueAvailable(b),true);
  assert.equal(M.authoredCueDismissed(b),false);
  assert.equal(M.authoredCueAvailable(battle(f,"b2","npc2")),true);
  assert.equal(M.authoredCueAvailable(battle(f,"guide-battle","guide")),false);
  assert.equal(M.authoredCueAvailable(battle(f,"villain-battle","villain")),false);
  f.reason("FLAG_ON");assert.equal(M.authoredCueAvailable(b),false);f.reason("FLAG_OFF");
  f.failWrite(true);assert.equal(M.dismissAuthoredCue(b),false);
  assert.equal(M.authoredCueDismissed(b),true);f.failWrite(false);
  const snapshot=f.storage.get(key);assert.equal(M.dismissAuthoredCue(b),true);
  assert.equal(f.storage.get(key),snapshot);
  assert.equal(M.authoredCueDismissed(b),true);
  assert.equal(f.saved()?.learned?.authored,undefined);
  f.close();
  const re=setup(tree,f.storage),RM=re.Game.MiniOnboarding,pending=battle(re,"b3","npc2");
  assert.equal(RM.authoredCueAvailable(pending),true);
  assert.equal(RM.authoredCueDismissed(pending),true);
  pending.localDraftExchange={actorRanks:{},authoredText:false};
  assert.equal(RM.noteRevealed(pending),false);assert.equal(RM.authoredCueAvailable(pending),false);
  assert.equal(re.saved()?.learned?.authored,undefined);
  const unconfirmed=setup(tree);unconfirmed.s.progress.lightOnboarding.battleId="unconfirmed";
  assert.equal(unconfirmed.Game.MiniOnboarding.authoredCueAvailable(battle(unconfirmed)),false);
  const malformed=setup(tree);malformed.s.progress.miniOnboarding={version:1,learned:{fake:true}};
  assert.equal(malformed.Game.MiniOnboarding.authoredCueAvailable(battle(malformed)),false);
 });
 test(tree+" crowd guide uses confirmed world receipt without saving an active dispute",()=>{
  const f=setup(tree),M=f.Game.MiniOnboarding;
  assert.equal(f.Game.OrdinaryWorld.captureConfirmed().kind,"saved");const checkpoint=f.storage.get(key);
  const b=battle(f);
  assert.equal(M.noteCrowdParticipant(b),false);
  Object.assign(b,{status:"crowd",crowd:{ordinaryLocalBallot:true,decided:false},localDraftExchange:{actorRanks:{me:"y",npc:"y"},authoredText:true}});
  f.blocked(true);assert.equal(M.noteCrowdParticipant(b),true);assert.equal(M.noteCrowdParticipant(b),false);
  assert.equal(f.storage.get(key),checkpoint);assert.ok(f.document.getElementById("miniObGuideButton"));assert.ok(f.document.getElementById("miniObGuideEmptyButton"));assert.equal(f.document.getElementById("mobileDmEmptyLabel").hidden,true);
  assert.ok(f.document.getElementById("miniObGuideMessage").textContent.includes("Ты участник"));
  assert.equal(f.notice(),undefined);assert.equal(f.s.progress.miniOnboarding,undefined);
  const ev={aId:"npc",bId:"npc2",state:"open",canonicalNpcRound:true,crowd:{decided:false}};
  assert.equal(M.noteCrowdViewer(ev),false);f.s.events.push(ev);
  assert.equal(M.noteCrowdViewer(ev),true);assert.equal(M.noteCrowdViewer(ev),false);assert.equal(f.storage.get(key),checkpoint);
  assert.ok(f.document.getElementById("miniObGuideMessage").textContent.includes("воздержаться"));
  f.blocked(false);f.close();const reboot=setup(tree,f.storage);reboot.Game.MiniOnboarding.renderGuide();
  assert.ok(reboot.document.getElementById("miniObGuideMessage").textContent.includes("Ты участник"));
  assert.ok(reboot.document.getElementById("miniObGuideMessage").textContent.includes("воздержаться"));
  reboot.reason("FLAG_ON");reboot.Game.MiniOnboarding.renderGuide();assert.equal(reboot.document.getElementById("miniObGuideButton"),undefined);assert.equal(reboot.document.getElementById("miniObGuideEmptyButton"),undefined);
 });
 test(tree+" crowd wrong owner or failed UI storage leaves no visible fake lesson",()=>{
  const f=setup(tree),M=f.Game.MiniOnboarding;f.Game.OrdinaryWorld.captureConfirmed();
  const b=battle(f);Object.assign(b,{status:"crowd",crowd:{ordinaryLocalBallot:true,decided:false},localDraftExchange:{}});
  f.failWrite(true);assert.equal(M.noteCrowdParticipant(b),false);assert.equal(f.document.getElementById("miniObGuideButton"),undefined);
  f.failWrite(false);f.s.progress.lightOnboarding.battleId="different-world";assert.equal(M.noteCrowdParticipant(b),false);
  assert.equal(f.document.getElementById("miniObGuideButton"),undefined);
 });
 test(tree+" closing saves the event without losing an unseen lesson; explicit dismissal survives reload",()=>{
  const f=setup(tree),M=f.Game.MiniOnboarding;
  f.Game.OrdinaryWorld.captureConfirmed();f.blocked(true);
  assert.equal(M.observe("sticker"),true);assert.equal(f.notice(),undefined);
  f.blocked(false);f.close();assert.equal(f.saved().learned.sticker,true);
  const re=setup(tree,f.storage);re.Game.MiniOnboarding.renderSavedLessons();
  assert.ok(re.notice().includes("Стикеры"));re.document.getElementById("miniObNotice").children[1].click();
  assert.equal(re.notice(),undefined);re.Game.MiniOnboarding.renderSavedLessons();assert.equal(re.notice(),undefined);
  re.close();const re2=setup(tree,f.storage);re2.Game.MiniOnboarding.renderSavedLessons();assert.equal(re2.notice(),undefined);
 });
 test(tree+" normal full render restores saved chat notice and empty private guide with DM closed",()=>{
  const f=setup(tree),M=f.Game.MiniOnboarding;f.Game.OrdinaryWorld.captureConfirmed();M.observe("sticker");
  const b=battle(f);Object.assign(b,{status:"crowd",crowd:{ordinaryLocalBallot:true,decided:false},localDraftExchange:{}});
  assert.equal(M.noteCrowdParticipant(b),true);f.close();
  const re=setup(tree,f.storage),Game=re.Game;re.s.dm={open:false};
  const ui=readFileSync(resolve(repo,tree,"ui/ui-core.js"),"utf8");
  const start=ui.indexOf("      if (UI.renderDM && S.dm.open) UI.renderDM();"),end=ui.indexOf("      Game.OrdinaryStickers?.refresh?.();",start);
  assert.ok(start>=0&&end>start);
  assert.equal(re.notice(),undefined);assert.equal(re.document.getElementById("miniObGuideEmptyButton"),undefined);
  const UI={renderDM(){throw Error("closed private panel must not open");}};
  vm.runInNewContext(ui.slice(start,end),{UI,S:re.s,Game});
  assert.ok(re.notice()?.includes("Стикеры"));assert.ok(re.document.getElementById("miniObGuideEmptyButton"));
  assert.equal(re.s.dm.open,false);
 });
 test(tree+" native scheduled DM requests ordinary render only after actual append",()=>{
  const src=readFileSync(resolve(repo,tree,"ui/ui-loops.js"),"utf8");
  const start=src.indexOf("    function scheduleNpcDm() {"),end=src.indexOf("    function pickBattleOpponentId",start);assert.ok(start>=0&&end>start);
  for(const mode of ["positive","noText","cooldown","paused"]){
   const calls=[],timers=[],npc={id:"npc_sad",name:"Грустный",role:"crowd"},st={npc:{lastDmAt:mode==="cooldown"?99000:0}};
   const Game={NPC:{pickReactingNpc:()=>npc,generateDmLine:()=>mode==="noText"?"":"incoming"},__A:{pushDm(...args){calls.push(["append",args[0],args[2]]);}}};
   const UI={requestRenderAll(){calls.push(["render"]);}};
   vm.runInNewContext(src.slice(start,end)+"\nscheduleNpcDm();",{Game,UI,getStateSafe:()=>st,isLive:()=>mode!=="paused",autoNpcAllowed:()=>true,npcDmTimer:null,Date:{now:()=>100000},setTimeout:fn=>{timers.push(fn);return timers.length;}});
   assert.equal(timers.length,1);timers.shift()();assert.equal(timers.length,1);
   assert.deepEqual(calls,mode==="positive"?[["append","npc_sad","incoming"],["render"]]:[]);
  }
 });
 test(tree+" scheduler uses one NPC sticker or existing text fallback, never both",()=>{
  const src=readFileSync(resolve(repo,tree,"ui/ui-loops.js"),"utf8");const start=src.indexOf("    function scheduleNpcDm() {"),end=src.indexOf("    function pickBattleOpponentId",start);
  for(const sent of [true,false]){
   const calls=[],timers=[],npc={id:"npc_meme",name:"Мемолог",role:"crowd"},st={npc:{lastDmAt:0}};
   const Game={NPC:{pickReactingNpc:()=>npc,generateDmLine:()=>"existing text"},OrdinaryStickers:{maybeNpcDmSticker(n){assert.equal(n,npc);if(sent)calls.push("sticker");return sent;}},__A:{pushDm(){calls.push("text");}}};
   vm.runInNewContext(src.slice(start,end)+"\nscheduleNpcDm();",{Game,UI:{requestRenderAll(){calls.push("render");}},getStateSafe:()=>st,isLive:()=>true,autoNpcAllowed:()=>true,npcDmTimer:null,Date:{now:()=>100000},setTimeout:fn=>{timers.push(fn);return timers.length;}});
   timers.shift()();assert.deepEqual(calls,sent?["sticker","render"]:["text","render"]);assert.equal(st.npc.lastDmAt,100000);assert.equal(timers.length,1);
  }
 });
 test(tree+" exact hook loading and no normal-game unrelated source changes",()=>{
 const doc=readFileSync(resolve(repo,tree,"index.html"),"utf8");
 const code=readFileSync(resolve(repo,tree,"conflict/conflict-core.js"),"utf8");
 assert.equal((doc.match(/ui\/mini-onboarding\.js/g)||[]).length,1);
 assert.equal((code.match(/MiniOnboarding\?\.noteBattleStart/g)||[]).length,2);
 assert.equal((code.match(/MiniOnboarding\?\.stageBattleResult/g)||[]).length,1);
 assert.equal((code.match(/MiniOnboarding\?\.noteCrowdParticipant/g)||[]).length,1);
 assert.equal((readFileSync(resolve(repo,tree,"ui/ui-dm.js"),"utf8").match(/MiniOnboarding\?\.stage/g)||[]).length,1);
 assert.equal((readFileSync(resolve(repo,tree,"ui/ordinary-stickers.js"),"utf8").match(/MiniOnboarding\?\.stage/g)||[]).length,2);
 assert.equal((readFileSync(resolve(repo,tree,"ui/ui-local-draft-duel.js"),"utf8").match(/MiniOnboarding\?\.noteRevealed/g)||[]).length,1);
 assert.equal((readFileSync(resolve(repo,tree,"ui/ui-events.js"),"utf8").match(/MiniOnboarding\?\.noteCrowdViewer/g)||[]).length,1);
 });
}
