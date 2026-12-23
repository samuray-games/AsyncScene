import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const normal={id:"normal",name:"Обычный",role:"crowd",npc:true,influence:3,sex:"m"};
const cop={id:"cop",name:"Полицейский",role:"cop",npc:true,influence:3,sex:"m"};
const villains=["toxic","bandit","mafia","mafioso","gopnik"].map(role=>({id:role,name:role,role,npc:true,influence:5,sex:"m"}));
function setup(source,players){
  const S={players:Object.fromEntries(players.map(p=>[p.id,{...p}])),_seededNPCs:true,npc:{},me:{name:"Игрок",influence:3}};
  const context={Game:{__S:S,Data:{}},console:{warn(){},log(){},error(){}},setTimeout(){return 1},clearTimeout(){},Date,Math:Object.create(Math)};
  context.window=context;
  vm.runInNewContext(source,context);
  return {context,Game:context.Game,S};
}
for(const tree of ["AsyncScene/Web","docs"]){
 const src=fs.readFileSync(path.join(root,tree,"npcs.js"),"utf8");
 const loops=fs.readFileSync(path.join(root,tree,"ui/ui-loops.js"),"utf8");
 test(tree+" automatic selectors prefer residents, never paused villains",()=>{
   const {context,Game}=setup(src,[normal,cop,...villains]);
   for(const random of [0,0.1,0.5,0.99]){
     context.Math.random=()=>random;
     for(let i=0;i<60;i++){
       const ambient=Game.NPC.randomForChat();
       assert.ok(ambient && ["crowd","cop"].includes(ambient.role));
       assert.ok(["crowd","cop"].includes(Game.NPC.pickReactingNpc().role));
       assert.equal(Game.NPC.randomForBattle().role,"crowd");
     }
   }
   assert.equal(Game.NPC.getAll().length,7);
   assert.equal(Game.NPC.isAggressiveRole(Game.NPC.getById("toxic")),true);
   assert.ok(Game.NPC.generateChatLine(Game.NPC.getById("toxic"))?.trim());
 });
 test(tree+" ordinary chat and player reactions continue with mixed and ordinary-only pools",()=>{
   for(const players of [[normal,...villains],[normal]]){
      const {Game}=setup(src,players);
      assert.equal(Game.NPC.tick("chat")?.npc?.role,"crowd");
      assert.equal(Game.NPC.reactToChat("привет","Игрок")?.npc?.role,"crowd");
   }
 });
 test(tree+" no quiet-pool fallback to villains when ordinary NPCs are absent",()=>{
   const {Game}=setup(src,villains);
   assert.equal(Game.NPC.randomForChat(),null);
   assert.equal(Game.NPC.pickReactingNpc(),null);
   assert.equal(Game.NPC.randomForBattle(),null);
   assert.equal(Game.NPC.tick("chat"),null);
   assert.equal(Game.NPC.reactToChat("привет","Игрок"),null);
   assert.equal(Game.NPC.generateReactionToMe(null,"Игрок"),"");
 });
 test(tree+" automated battle and event selection never falls back to paused villains",()=>{
   const helper=loops.slice(loops.indexOf("    const villainInitiativePaused = "),loops.indexOf("\n\n    // Guard: ensure"));
   const battle=loops.slice(loops.indexOf("    function pickBattleOpponentId("),loops.indexOf("\n    function runNpcBattleOnce("));
   const event=loops.slice(loops.indexOf("    function pickSafeEventNpc("),loops.indexOf("\n    function runNpcEventOnce("));
   assert.ok(helper&&battle&&event);
   for(const players of [[normal,...villains],villains]){
     const {context}=setup(src,players);
     const pick=vm.runInNewContext(helper+battle+event+"\n({battle:pickBattleOpponentId,event:pickSafeEventNpc})",context);
     for(let i=0;i<30;i++){
       assert.equal(pick.battle(new Set()),players.includes(normal)?"normal":null);
       assert.equal(pick.event()?.id??null,players.includes(normal)?"normal":null);
     }
   }
 });
 test(tree+" actual player chat wrapper reacts with an ordinary speaker",()=>{
   const {context,Game,S}=setup(src,[normal,...villains]);
   const helper=loops.slice(loops.indexOf("    const villainInitiativePaused = "),loops.indexOf("\n\n    // Guard: ensure"));
   const wrapper=loops.slice(loops.indexOf("    // Hook into player chat sending"),loops.lastIndexOf("\n  }\n\n  boot();"));
   const rows=[];
   context.UI={pushChat(msg){rows.push(msg);}};
   context.S=S;
   vm.runInNewContext(helper+"\nlet lastReactedMsgId=null; const warnOnce=()=>{};\n"+wrapper,context);
   context.UI.pushChat({id:"message-1",name:"Игрок",speakerId:"me",text:"Привет"});
   assert.equal(rows.length,2);
   assert.equal(rows[1].speakerId,"normal");
   assert.equal(rows[1].sourceTag,"player_reaction");
 });
}
for(const tree of ["AsyncScene/Web","docs"]){
 const src=fs.readFileSync(path.join(root,tree,"npcs.js"),"utf8");
 const loops=fs.readFileSync(path.join(root,tree,"ui/ui-loops.js"),"utf8");
 test(tree+" actual ambient and spontaneous DM timer callbacks choose residents only",()=>{
   const helper=loops.slice(loops.indexOf("    const villainInitiativePaused = "),loops.indexOf("\n\n    // Guard: ensure"));
   const timerFunctions=loops.slice(loops.indexOf("    function scheduleNpcChat("),loops.indexOf("\n    function pickBattleOpponentId("));
   for(const players of [[normal,...villains],villains]){
     const {context,Game,S}=setup(src,players);
     const timers=[],publicRows=[],dmRows=[];
     context.setTimeout=fn=>{timers.push(fn);return timers.length;};
     context.UI={pushChat(msg){publicRows.push(msg);}};
     context.S=S;
     Game.__A={pushDm(id,name,text){dmRows.push({id,name,text});}};
     vm.runInNewContext(helper+"\nlet npcChatTimer=null,npcDmTimer=null;const isLive=()=>true,isInBattleDecision=()=>false,getStateSafe=()=>S,warnOnce=()=>{};\n"+timerFunctions+"\nscheduleNpcChat();scheduleNpcDm();",context);
     timers.shift()();
     timers.shift()();
     assert.equal(publicRows.length,players.includes(normal)?1:0);
     assert.equal(dmRows.length,players.includes(normal)?1:0);
     if(publicRows.length) assert.equal(publicRows[0].speakerId,"normal");
     if(dmRows.length) assert.equal(dmRows[0].id,"normal");
   }
 });
}
for(const tree of ["AsyncScene/Web","docs"]){
 const src=fs.readFileSync(path.join(root,tree,"npcs.js"),"utf8");
 const loops=fs.readFileSync(path.join(root,tree,"ui/ui-loops.js"),"utf8");
 test(tree+" sparse pool does not turn cops into automatic chatter or fighters",()=>{
   const {context,Game,S}=setup(src,[cop,...villains]);
   for(let i=0;i<5;i++) assert.equal(Game.NPC.randomForChat(),null);
   S.npc.copBudget=0.99;
   assert.equal(Game.NPC.randomForChat().id,"cop");
   assert.equal(Game.NPC.randomForChat(),null);
   const helper=loops.slice(loops.indexOf("    const villainInitiativePaused = "),loops.indexOf("\n\n    // Guard: ensure"));
   const battle=loops.slice(loops.indexOf("    function pickBattleOpponentId("),loops.indexOf("\n    function runNpcBattleOnce("));
   const event=loops.slice(loops.indexOf("    function pickSafeEventNpc("),loops.indexOf("\n    function runNpcEventOnce("));
   const pick=vm.runInNewContext(helper+battle+event+"\n({battle:pickBattleOpponentId,event:pickSafeEventNpc})",context);
   assert.equal(pick.battle(new Set()),null);
   assert.equal(pick.event(),null);
   S.players.normal={...normal};
   S.battleCooldowns={normal:Date.now()};
   assert.equal(pick.battle(new Set()),null);
 });
 test(tree+" legacy role alias is also paused for automatic selection",()=>{
   const typeOnly={id:"legacy",name:"Legacy",type:"toxic",npc:true};
   const {Game}=setup(src,[typeOnly,normal]);
   assert.equal(Game.NPC.isAutomaticNpcPaused(typeOnly),true);
   assert.equal(Game.NPC.randomForChat().id,"normal");
   assert.equal(Game.NPC.pickReactingNpc().id,"normal");
 });
}
