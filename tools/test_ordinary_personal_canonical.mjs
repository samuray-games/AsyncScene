import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import test from "node:test";
const files=["data.js","npcs.js","conflict/tactical-resolver.js","conflict/local-draft-duel.js","conflict/conflict-core.js","conflict/conflict-economy.js","conflict/conflict-api.js","ui/ui-local-draft-duel.js","ui/ordinary-history.js"];
const tree=process.env.POLEMIA_TEST_TREE||"docs";
assert.ok(["docs","AsyncScene/Web"].includes(tree));
const inputs=files.map(name=>fs.readFileSync(new URL("../"+tree+"/"+name,import.meta.url),"utf8"));
class FakeNode {
  constructor(tag, document) {
    this.tagName = String(tag).toUpperCase();
    this.document = document;
    this.className = "";
    this.textContent = "";
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.dataset = {};
    this.attributes = {};
    this.children = [];
    this.listeners = {};
    this.parentNode = null;
    this.classList = {
      add: (...names) => {
        const current = new Set(this.className.split(" ").filter(Boolean));
        names.forEach(name => current.add(name));
        this.className = Array.from(current).join(" ");
      },
      contains: name => this.className.split(" ").includes(name),
      remove: name => {
        this.className = this.className.split(" ").filter(item => item !== name).join(" ");
      }
    };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, listener) { (this.listeners[name] ||= []).push(listener); }
  append(...items) {
    for (const item of items) {
      item.parentNode = this;
      this.children.push(item);
    }
  }
  after(item) {
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    item.parentNode = this.parentNode;
    siblings.splice(index + 1, 0, item);
  }
  remove() {
    if (!this.parentNode) return;
    const siblings = this.parentNode.children;
    const index = siblings.indexOf(this);
    if (index >= 0) siblings.splice(index, 1);
    this.parentNode = null;
  }
  focus() { this.document.activeElement = this; }
  dispatch(name, extra = {}) {
    const event = {
      target: this,
      stopPropagation() {},
      preventDefault() {},
      isComposing: false,
      shiftKey: false,
      ...extra
    };
    for (const listener of this.listeners[name] || []) listener(event);
  }
  click() { this.dispatch("click"); }
  querySelector() { return null; }
}

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}



function fresh(state,mode="ordinary"){
  let time=1700000000000; class Clock extends Date {static now(){return time;}}; let prng=17; const math=Object.create(Math); math.random=()=>((prng=(prng*1664525+1013904223)>>>0)/4294967296);
  const document={activeElement:null,addEventListener(){},
    createElement(tag){return new FakeNode(tag,document);},getElementById(){return null;}};
  const Game={__S:state,UI:{},SocialConfig:{read:()=>mode==="signed"?({enabled:true}):({enabled:false,reason:"FLAG_OFF"})}};
  const storage=new Map([["AsyncScene_direct_default_nickname_v1",state.me.name]]);
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const win={Game,document,localStorage,console:{warn(){},error(){},log(){}},setTimeout(){return 1;},clearTimeout(){},setInterval(){return 1;},clearInterval(){},Date:Clock,Math:math,URLSearchParams};
  win.window=win;
  const ctx=vm.createContext(win);
  for(let i=0;i<inputs.length;i++)vm.runInContext(inputs[i],ctx,{filename:files[i]});
  return {Game,document,advance(ms){time+=ms;}};
}
function mount(env,battle){
  const card=env.document.createElement("div");
  assert.equal(env.Game.UI.renderLocalDraftDuel(card,battle,"Книголюб"),true);
  const all=descendants(card);
  const find=cls=>all.find(n=>n.classList.contains(cls));
  return {card,all,find};
}


const levels={y:3,o:7,r:15}, attacks=["N","P","T"], defenses=["S","C","G"];
function fixture(mc,nc,incoming,mode="ordinary",npcMoves={attack:0,defense:1}) {
 const battle={id:"personal-canonical",opponentId:"npc_fixture",fromThem:incoming,localDraftMode:"two-role-v1",status:incoming?"pickDefense":"pickAttack",localChatAnchor:{messageId:"m1",targetId:"npc_fixture"}};
 const state={me:{id:"me",name:"Вымышленный игрок",influence:levels[mc],points:20,wins:0,winsSinceInfluence:0},players:{npc_fixture:{id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd",influence:levels[nc],points:20}},battles:[battle],isStarted:true};
 if(mode==="demo")state.flags={stage715Demo:true};
 if(mode==="ordinary")battle.localDraftNpcMoves=Object.freeze({...npcMoves});
 return {battle,state,env:fresh(state,mode)};
}
function verdict(r){return {A_WIN:"win",B_WIN:"lose",DRAW:"draw"}[r.mechanicalOutcome];}
for(const mc of Object.keys(levels))for(const nc of Object.keys(levels))for(const incoming of [false,true])test(`actual personal ${mc}/${nc} incoming=${incoming}: all 9 move pairs`,()=>{
 for(let a=0;a<3;a++)for(let d=0;d<3;d++){
  const {battle,state,env}=fixture(mc,nc,incoming,"ordinary",{attack:(a+1)%3,defense:(d+1)%3}),{Game}=env;
  const snap=(c,at,df,role)=>({attackColor:c,defenseColor:c,attackType:attacks[at],defenseType:defenses[df],role});
  const expected=Game.TacticalCombatV1.resolve(snap(mc,a,d,"player"),snap(nc,(a+1)%3,(d+1)%3,"crowd"),"tactical_v1");
  assert.ok(expected.ok);
  assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,a,d).ok,true);
  const x=battle.localDraftExchange;
  assert.equal(x.rulesVersion,"tactical_v1");
  assert.equal(x.actorRanks.me,mc);assert.equal(x.actorRanks.npc,nc);
  assert.equal(x.verdict,verdict(expected));assert.equal(x.ours,expected.hitA);assert.equal(x.theirs,expected.hitB);
  assert.ok(x.attackWhy);assert.ok(x.defenseWhy);assert.ok(x.scene);
  assert.equal(x.npcAttack,(a+1)%3);assert.equal(x.npcDefense,(d+1)%3);
  assert.equal(x.sequence.find(row=>row[0]==="npc"&&row[1]!=="Защита")[2],Game.LocalDraftDuel.playerLine("attack",x.npcAttack,!incoming));
  assert.equal(x.sequence.find(row=>row[0]==="npc"&&row[1]==="Защита")[2],Game.LocalDraftDuel.playerLine("defense",x.npcDefense,!incoming));
  if(x.verdict==="draw"){assert.equal(battle.status,"crowd");env.advance(60000);Game.Conflict.applyCrowdVote(battle.id);}
  assert.equal(battle.finished,true);assert.equal(battle.result,x.verdict);
  const saved=Game.Conflict.readOrdinaryLocalDraftCardHistory();
  assert.equal(saved.kind,"ordinary-card-history");assert.equal(saved.cards[0].localDraftExchange.rulesVersion,"tactical_v1");
  assert.equal(saved.cards[0].result,battle.result);
  assert.equal(Game.OrdinaryHistory.forState(state).read().rows[0].result,battle.result);
  const ui=mount(env,battle);assert.ok(ui.find("localDraftResult"));
  const before=JSON.stringify(state);assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,a,d).ok,false);assert.equal(JSON.stringify(state),before);
 }
});
test("authored decisive personal still opens the ordinary crowd",()=>{
 const {battle,state,env}=fixture("r","y",false);
 for(let i=0;i<14;i++)state.players["npc_s"+i]={id:"npc_s"+i,name:"Сосед "+i,npc:true,role:"crowd",influence:3,points:10};
 const {Game}=env;assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,0,2,{attack:"Свои отдельные слова."}).ok,true);
 assert.notEqual(battle.localDraftExchange.verdict,"draw");assert.equal(battle.localDraftExchange.authoredText,true);assert.equal(battle.status,"crowd");assert.equal(state.me.points,20);
 for(let i=0;i<60&&!battle.finished;i++){env.advance(1000);Game.Conflict.applyCrowdVote(battle.id);}
 assert.equal(battle.finished,true);assert.equal(Object.keys(battle.crowd.voters).length,7);
 assert.equal(Game.Conflict.readOrdinaryLocalDraftCardHistory().cards[0].ordinaryCrowdFinal,true);
 assert.equal(Game.OrdinaryHistory.forState(state).read().rows[0].result,battle.result);
});
for(const mode of ["demo","signed"])test(`old ${mode} remains markerless`,()=>{
 const {battle,env}=fixture("r","y",false,mode),{Game}=env;
 const old=Game.LocalDraftDuel.judge(0,2,1,0);
 assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,0,2).ok,true);
 assert.equal(battle.localDraftExchange.rulesVersion,undefined);assert.equal(battle.localDraftExchange.verdict,old.verdict);
});
test("old unmarked historic exchange still validates as old without rejudging",()=>{
 const {battle,env}=fixture("r","y",false,"demo"),{Game}=env;
 assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,2,0).ok,true);
 const x=battle.localDraftExchange;assert.equal(x.rulesVersion,undefined);assert.equal(battle.finished,true);
 assert.equal(Game.Conflict.readOrdinaryLocalDraftCardHistory().kind,"ordinary-card-history");
});

test("all 1458 ordinary combinations use exactly the canonical result with both equal-rank directions having possible wins",()=>{
 const {env}=fixture("y","y",false),{Game}=env;
 const snap=(c,a,d,r)=>({attackColor:c,defenseColor:c,attackType:attacks[a],defenseType:defenses[d],role:r});
 let count=0;
 for(const mc of Object.keys(levels))for(const nc of Object.keys(levels))for(const inc of [false,true]){
  const outcomes=new Set();
  for(let a=0;a<3;a++)for(let d=0;d<3;d++)for(let na=0;na<3;na++)for(let nd=0;nd<3;nd++){
   const result=Game.TacticalCombatV1.resolve(snap(mc,a,d,"player"),snap(nc,na,nd,"crowd"),"tactical_v1");
   const reveal=Game.LocalDraftDuel.reveal(a,d,inc,undefined,{me:mc,npc:nc},{attack:na,defense:nd});
   assert.equal(reveal.verdict,verdict(result));assert.equal(reveal.ours,result.hitA);assert.equal(reveal.theirs,result.hitB);
   outcomes.add(reveal.verdict);count++;
  }
  if(mc===nc)assert.deepEqual([...outcomes].sort(),["draw","lose","win"]);
 }
 assert.equal(count,1458);
});
for(const fromThem of [false,true])test("real API preselects NPC moves once at creation, incoming="+fromThem,()=>{
 const {env,state}=fixture("y","y",fromThem),{Game}=env;
 state.battles=[];state.flags={started:true};Game.Stage7FirstExperience={isPending:()=>false};Game.Stage715Demo={isActive:()=>false};
 // VM fixture does not load the full legacy argument catalog; supply its usual
 // canonical shape only, not the new choice logic.
 if(fromThem)Game.NPC.pickAttackByInfluence=()=>({id:"canon_fixture",type:"yesno",text:"Вымышленная реплика",_color:"y"});
 const old=Game.Data.pick;let picks=0;
 Game.Data.pick=values=>{if(values.length===3&&values.every((x,i)=>x===i)){picks++;return picks%3;}return old(values);};
 const result=fromThem?Game.Conflict.incoming("npc_fixture",{inlineDraftExchange:true}):Game.Conflict.startWith("npc_fixture",{inlineDraftExchange:true});
 assert.equal(result.ok,true,JSON.stringify(result));const battle=result.battle||state.battles[0];
 assert.equal(battle.localDraftMode,"two-role-v1");assert.ok(battle.localDraftNpcMoves);assert.equal(picks,2);
 assert.equal(battle.localDraftNpcMoves.attack,1);assert.equal(battle.localDraftNpcMoves.defense,2);
 mount(env,battle);mount(env,battle);
 assert.equal(picks,2);
 Game.Conflict.bindLocalDraftChatAnchor?.(battle.id,{messageId:"m1",targetId:"npc_fixture"});
 assert.equal(Game.Conflict.commitLocalDraftExchange(battle.id,0,0).ok,true);
 assert.equal(battle.localDraftExchange.npcAttack,1);assert.equal(battle.localDraftExchange.npcDefense,2);assert.equal(picks,2);
});
