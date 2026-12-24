import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import test from "node:test";
const files=["data.js","npcs.js","conflict/local-draft-duel.js","conflict/conflict-core.js","conflict/conflict-economy.js","conflict/conflict-api.js","ui/ui-local-draft-duel.js","ui/ordinary-history.js"];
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



function fresh(state){
  let time=1700000000000; class Clock extends Date {static now(){return time;}}; let prng=17; const math=Object.create(Math); math.random=()=>((prng=(prng*1664525+1013904223)>>>0)/4294967296);
  const document={activeElement:null,addEventListener(){},
    createElement(tag){return new FakeNode(tag,document);},getElementById(){return null;}};
  const Game={__S:state,UI:{},SocialConfig:{read:()=>({enabled:false,reason:"FLAG_OFF"})}};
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

test("ordinary NPC tie: native crowd resolves once, no participant votes",()=>{
 const players={npc_fixture:{id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd",influence:3,points:10}};
 for(let i=0;i<14;i++)players["npc_s"+i]={id:"npc_s"+i,name:"Сосед "+i,npc:true,role:"crowd",influence:3,points:10};
 const battle={id:"npc-personal-tie",opponentId:"npc_fixture",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"m1",targetId:"npc_fixture"}};
 const state={me:{id:"me",name:"Сосед",influence:3,points:10,wins:0,winsSinceInfluence:0},players,battles:[battle]};
 const env=fresh(state);
 const first=env.Game.Conflict.commitLocalDraftExchange(battle.id,0,0);
 assert.equal(first.ok,true);assert.equal(battle.localDraftExchange.verdict,"draw");
 assert.equal(battle.status,"crowd");assert.equal(battle.finished,false);
 assert.equal(battle.crowd.cap,7);assert.equal(battle.crowd.countdownEndMs-battle.crowd.countdownStartMs,60000);
 assert.equal(mount(env,battle).find("localDraftResult").children[0].textContent,"Толпа решает");
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,0,0).ok,false);
 for(let i=0;i<60&&!battle.finished;i++){env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);}
 assert.equal(battle.finished,true);assert.equal(battle.resolved,true);
 const votes=Object.entries(battle.crowd.voters);
 assert.ok(votes.length>0);assert.ok(votes.length<=7);
 assert.ok(votes.every(([id,side])=>id!=="me"&&id!=="npc_fixture"&&players[id]?.role==="crowd"&&["a","b"].includes(side)));
 const a=votes.filter(v=>v[1]==="a").length,b=votes.length-a;
 assert.equal(battle.result,a===b?"draw":a>b?"win":"lose");
 assert.equal(mount(env,battle).find("localDraftCrowdTally").textContent,"Толпа: Я "+a+" · Книголюб "+b);
 const saved=env.Game.Conflict.readOrdinaryLocalDraftCardHistory();
 assert.equal(saved.kind,"ordinary-card-history");assert.equal(saved.cards[0].result,battle.result);
 assert.equal(saved.cards[0].ordinaryCrowdFinal,true);
 const stable=JSON.stringify(state);env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);assert.equal(JSON.stringify(state),stable);
 console.log(JSON.stringify({votes:votes.length,player:a,npc:b,result:battle.result,points:state.me.points,opponentPoints:players.npc_fixture.points}));
});
test("ordinary tie with no eligible bystanders ends neutrally at its real deadline",()=>{
 const battle={id:"npc-empty-crowd",opponentId:"npc_fixture",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"m1",targetId:"npc_fixture"}};
 const state={me:{id:"me",name:"Сосед",influence:3,points:10,wins:0,winsSinceInfluence:0},players:{npc_fixture:{id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd",influence:3,points:10}},battles:[battle]};
 const env=fresh(state);
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,0,0).ok,true);
 assert.equal(battle.finished,false);
 env.advance(60000);env.Game.Conflict.applyCrowdVote(battle.id);
 assert.equal(battle.result,"draw");assert.equal(battle.finished,true);assert.equal(battle.resolved,true);
 assert.deepEqual(Object.keys(battle.crowd.voters),[]);
 assert.equal(state.me.points,10);assert.equal(state.players.npc_fixture.points,10);
 const row=env.Game.Conflict.readOrdinaryLocalDraftCardHistory().cards[0];
 assert.equal(row.result,"draw");assert.equal(row.ordinaryCrowdFinal,true);
 const stable=JSON.stringify(state);env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);assert.equal(JSON.stringify(state),stable);
});

test("AUTHORED_TEXT decisive ordinary personal exchange must open crowd",()=>{
 const battle={id:"npc-authored",opponentId:"npc_fixture",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"m1",targetId:"npc_fixture"}};
 const state={me:{id:"me",name:"Сосед",influence:3,points:10,wins:0,winsSinceInfluence:0},players:{npc_fixture:{id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd",influence:3,points:10}},battles:[battle]};
 for(let i=0;i<14;i++)state.players["npc_s"+i]={id:"npc_s"+i,name:"Сосед "+i,npc:true,role:"crowd",influence:3,points:10};
 const env=fresh(state);const first=env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0,{attack:"Давай обсудим то, что произошло."});
 assert.equal(first.ok,true);assert.equal(battle.localDraftExchange.verdict,"win");
 console.log(JSON.stringify({mechanical:battle.localDraftExchange.verdict,status:battle.status,finished:battle.finished,points:state.me.points}));
 assert.equal(battle.status,"crowd");assert.equal(battle.finished,false);assert.equal(state.me.points,10);
 assert.equal(battle.localDraftExchange.authoredText,true);
 assert.equal(env.Game.Conflict.readOrdinaryLocalDraftCardHistory().cards[0].finished,false);
 for(let i=0;i<60&&!battle.finished;i++){env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);}
 assert.equal(battle.finished,true);assert.equal(battle.resolved,true);
 const votes=Object.entries(battle.crowd.voters),myVotes=votes.filter(v=>v[1]==="a").length,otherVotes=votes.length-myVotes;
 assert.equal(votes.length,7);assert.equal(battle.result,myVotes===otherVotes?"draw":myVotes>otherVotes?"win":"lose");
 const history=env.Game.Conflict.readOrdinaryLocalDraftCardHistory();assert.equal(history.kind,"ordinary-card-history");
 const saved=history.cards[0];assert.equal(saved.result,battle.result);assert.equal(saved.localDraftExchange.authoredText,true);assert.equal(saved.ordinaryCrowdFinal,true);
 assert.equal(saved.localDraftExchange.sequence[0][2],"Давай обсудим то, что произошло.");
 state.isStarted=true;
 const archive=env.Game.OrdinaryHistory.forState(state);assert.equal(archive.capture(history,()=>"Книголюб").kind,"saved-history");
 const recovered=env.Game.OrdinaryHistory.forState(state).read();assert.equal(recovered.kind,"history");assert.equal(recovered.rows[0].result,battle.result);assert.equal(recovered.rows[0].lines[0][2],"Давай обсудим то, что произошло.");
 assert.equal(archive.capture(history,()=>"Книголюб").kind,"unchanged");
 assert.equal(mount(env,battle).find("localDraftCrowdTally").textContent,"Толпа: Я "+myVotes+" · Книголюб "+otherVotes);
 const stable=JSON.stringify(state);env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);assert.equal(JSON.stringify(state),stable);
 console.log(JSON.stringify({mechanical:"win",recognized:battle.result,votes:votes.length,player:myVotes,npc:otherVotes,points:state.me.points}));
});
function freshDecisive(tag){
 const battle={id:tag,opponentId:"npc_fixture",fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack",localChatAnchor:{messageId:"m1",targetId:"npc_fixture"}};
 const state={me:{id:"me",name:"Сосед",influence:3,points:10,wins:0,winsSinceInfluence:0},players:{npc_fixture:{id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd",influence:3,points:10}},battles:[battle]};
 return {battle,state,env:fresh(state)};
}
test("alternate supplied template and punctuation-only edit remain immediate",()=>{
 const {env,battle,state}=freshDecisive("template");const D=env.Game.LocalDraftDuel;
 const line=D.playerLine("attack",2,false,1).toUpperCase().replace(/[?!.,]/g,"");
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0,{attack:line,attackVariant:1}).ok,true);
 assert.equal(battle.localDraftExchange.authoredText,false);assert.equal(battle.result,"win");assert.equal(battle.finished,true);assert.equal(battle.crowd,null);assert.equal(state.me.points,12);
});
test("own defense words open same crowd even without bystanders and settle neutral",()=>{
 const {env,battle,state}=freshDecisive("own-defense");
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0,{defense:"Давай без этого."}).ok,true);
 assert.equal(battle.localDraftExchange.authoredText,true);assert.equal(battle.status,"crowd");assert.equal(state.me.points,10);
 env.advance(60000);env.Game.Conflict.applyCrowdVote(battle.id);assert.equal(battle.finished,true);assert.equal(battle.result,"draw");assert.equal(state.me.points,10);
 assert.equal(env.Game.Conflict.readOrdinaryLocalDraftCardHistory().cards[0].ordinaryCrowdFinal,true);
});

test("unrelated incoming exchange still awaiting its chat anchor cannot block valid finished history",()=>{
 const {env,battle,state}=freshDecisive("finished-history");
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,0,0).ok,true);
 env.advance(60000);env.Game.Conflict.applyCrowdVote(battle.id);
 assert.equal(battle.finished,true);assert.equal(battle.resolved,true);state.isStarted=true;
 const pending={id:"incoming-without-anchor",opponentId:"npc_fixture",fromThem:true,localDraftMode:"two-role-v1",status:"pickDefense"};
 state.battles.unshift(pending);
 const projected=env.Game.Conflict.readOrdinaryLocalDraftCardHistory();
 console.log(JSON.stringify({validFinished:battle.finished,pendingAnchor:!!pending.localChatAnchor,projection:projected.kind}));
 assert.equal(projected.kind,"ordinary-card-history");assert.equal(projected.cards.length,1);assert.equal(projected.cards[0].id,battle.id);
 const archive=env.Game.OrdinaryHistory.forState(state);assert.equal(archive.capture(projected,()=>"Книголюб").kind,"saved-history");
 assert.equal(archive.read().rows[0].id,battle.id);
 pending.localChatAnchor={messageId:"npc-invite-incoming-without-anchor",targetId:"npc_fixture"};
 const bound=env.Game.Conflict.readOrdinaryLocalDraftCardHistory();assert.equal(bound.kind,"ordinary-card-history");
 assert.equal(bound.cards.find(c=>c.id===pending.id).finished,false);
 assert.equal(archive.capture(bound,()=>"Книголюб").kind,"unchanged");assert.equal(archive.read().rows.length,1);
 // Completed malformed records are still not accepted or stored as history.
 delete pending.localChatAnchor;pending.finished=true;pending.resolved=true;pending.status="finished";
 assert.equal(env.Game.Conflict.readOrdinaryLocalDraftCardHistory().kind,"incomplete");
 assert.equal(archive.read().rows.length,1);
});

test("verified direct result and crowd result persist without a chat render",()=>{
 for(const mode of ["direct","authored","neutral"]){
  const {env,battle,state}=freshDecisive("terminal-"+mode);state.isStarted=true;
  const archive=env.Game.OrdinaryHistory.forState(state);assert.ok(archive);assert.equal(archive.read().kind,"missing");
  if(mode==="authored")for(let i=0;i<14;i++)state.players["npc_s"+i]={id:"npc_s"+i,name:"Сосед "+i,npc:true,role:"crowd",influence:3,points:10};
  const own=mode==="authored"?{attack:"Своя отдельная реплика."}:undefined;
  assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,mode==="neutral"?0:2,0,own).ok,true);
  if(mode!=="direct"){
   assert.equal(battle.finished,false);assert.equal(archive.read().kind,"missing");
   for(let i=0;i<60&&!battle.finished;i++){env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);}
  }
  assert.equal(battle.finished,true);assert.equal(battle.resolved,true);
  const stored=archive.read();assert.equal(stored.kind,"history",mode);assert.equal(stored.rows.length,1);assert.equal(stored.rows[0].id,battle.id);assert.equal(stored.rows[0].result,battle.result);
  assert.equal(JSON.stringify(stored.rows[0].lines.map(row=>row[2])),JSON.stringify(Array.from(battle.localDraftExchange.sequence,row=>row[2])));
  const before=JSON.stringify(stored);env.Game.Conflict.applyCrowdVote(battle.id);assert.equal(JSON.stringify(archive.read()),before);
 }
 // Duplicate IDs or an unavailable ordinary profile must never save a target.
 const {env,battle,state}=freshDecisive("blocked-target");state.isStarted=true;
 const owner=env.Game.OrdinaryHistory.forState(state);state.battles.push({...battle});
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0).ok,true);
 assert.equal(owner.read().kind,"missing");assert.equal(env.Game.Conflict.readOrdinaryLocalDraftCardHistory(battle.id).kind,"incomplete");
 state.battles.pop();env.Game.SocialConfig.read=()=>({enabled:true,reason:"SIGNED"});
 assert.equal(env.Game.Conflict.captureOrdinaryLocalDraftHistory(battle.id).kind,"unavailable");assert.equal(owner.read().kind,"missing");
});

test("ordinary challenge to npc_weak must never activate the legacy tutorial callback",()=>{
 const state={me:{id:"me",name:"Сосед",points:10},flags:{started:true},isStarted:true,
  players:{npc_weak:{id:"npc_weak",name:"Слабак",npc:true,role:"crowd",points:10}},battles:[],battleCooldowns:{}};
 const memory=new Map(),storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
 const doc={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){}};
 const Game={__S:state,UI:{S:state,$:()=>null,escapeHtml:String},Conflict:{start:(id,opts)=>{
   const battle={id:"fixture-ordinary",opponentId:id,fromThem:false,status:"pickAttack",localDraftMode:opts?.inlineDraftExchange?"two-role-v1":null};state.battles.push(battle);return {ok:true,battle};
 }}};
 const scope={Game,document:doc,localStorage:storage,location:{search:""},URLSearchParams,console:{warn(){},log(){},error(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},addEventListener(){}};scope.window=scope;
 const context=vm.createContext(scope);
 const load=name=>vm.runInContext(fs.readFileSync(new URL("../"+tree+"/ui/"+name,import.meta.url),"utf8"),context,{filename:name});
 load("ui-stage7-first-experience.js");
 // Ordinary entry already completed, never opt into or start legacy training.
 Game.Stage7FirstExperience={isPending:()=>false};
 assert.equal(Game.Stage715Demo.isActive(),false);load("ui-battles.js");
 const outcome=Game.UI.startOrdinaryNpcChatChallenge("npc_weak");assert.equal(outcome.ok,true);assert.equal(outcome.battle.localDraftMode,"two-role-v1");
 console.log(JSON.stringify({ordinaryChallenge:true,historicFlag:state.flags.stage715Demo===true,checkpointWritten:memory.has("AsyncScene_stage715_gameplay_v1"),tutorialBattleMarked:outcome.battle.meta?.stage715FirstIndependentBattle===true}));
 assert.notEqual(state.flags.stage715Demo,true);assert.equal(memory.has("AsyncScene_stage715_gameplay_v1"),false);
 assert.notEqual(outcome.battle.meta?.stage715FirstIndependentBattle,true);assert.equal(Game.Stage715Demo.isActive(),false);
});

test("ordinary direct participant reacts to the verified recognised result, not an unrelated or pending battle",()=>{
 const {env,battle,state}=freshDecisive("outcome-reaction");state.isStarted=true;
 const npc=state.players.npc_fixture, other={id:"npc_other",name:"Другой",npc:true,role:"crowd",influence:3,points:10};state.players[npc.id]=npc;state.players[other.id]=other;
 const seen=[];const speech=env.Game.NPCSpeech,old=speech.generateRuntimeNpcLine;
 speech.generateRuntimeNpcLine=function(ctx,fallback){const line=old.call(this,ctx,fallback);seen.push({block:ctx.block,line});return line;};
 const react=p=>{seen.length=0;const line=env.Game.NPC.generateReactionToMe(p,state.me.name);assert.ok(line.trim());return {line,block:seen[0]?.block,generated:seen[0]?.line};};
 assert.equal(react(npc).block,"threats");
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0).ok,true);assert.equal(battle.result,"win");
 const lost=react(npc);console.log(JSON.stringify({playerWon:true,npcBlock:lost.block,npcLine:lost.line}));
 assert.equal(lost.block,"defeat");assert.ok(lost.generated&&lost.line.toLowerCase().includes(lost.generated.toLowerCase()));
 assert.equal(react(other).block,"threats");
 state.battles.unshift({id:"current-pending",opponentId:npc.id,fromThem:false,localDraftMode:"two-role-v1",status:"pickAttack"});
 assert.equal(react(npc).block,"threats");state.battles.shift();
 env.Game.SocialConfig.read=()=>({enabled:true,reason:"SIGNED"});assert.equal(react(npc).block,"threats");
});

test("NPC reaction follows crowd-recognised win rather than the player's mechanical win",()=>{
 const {env,battle,state}=freshDecisive("crowd-reaction");state.isStarted=true;
 for(let i=0;i<14;i++)state.players["npc_s"+i]={id:"npc_s"+i,name:"Сосед "+i,npc:true,role:"crowd",influence:3,points:10};
 const npc=state.players.npc_fixture,seen=[];const speech=env.Game.NPCSpeech,old=speech.generateRuntimeNpcLine;
 speech.generateRuntimeNpcLine=function(ctx,fallback){const line=old.call(this,ctx,fallback);seen.push({block:ctx.block,line});return line;};
 assert.equal(env.Game.Conflict.commitLocalDraftExchange(battle.id,2,0,{attack:"Своя реплика."}).ok,true);assert.equal(battle.localDraftExchange.verdict,"win");assert.equal(battle.finished,false);
 env.Game.NPC.generateReactionToMe(npc,state.me.name);assert.equal(seen.at(-1).block,"threats");
 for(let i=0;i<60&&!battle.finished;i++){env.advance(1000);env.Game.Conflict.applyCrowdVote(battle.id);}
 assert.equal(battle.result,"lose");seen.length=0;const line=env.Game.NPC.generateReactionToMe(npc,state.me.name);
 assert.equal(seen[0].block,"victory");assert.ok(seen[0].line&&line.toLowerCase().includes(seen[0].line.toLowerCase()));
 console.log(JSON.stringify({mechanical:"win",recognized:"lose",npcBlock:seen[0].block,npcLine:line}));
 const neutral=freshDecisive("neutral-reaction");neutral.state.isStarted=true;
 for(const id of Object.keys(neutral.state.players))if(id!=="npc_fixture")delete neutral.state.players[id];
 const speech2=neutral.env.Game.NPCSpeech,orig2=speech2.generateRuntimeNpcLine,blocks=[];
 speech2.generateRuntimeNpcLine=function(ctx,fallback){blocks.push(ctx.block);return orig2.call(this,ctx,fallback);};
 assert.equal(neutral.env.Game.Conflict.commitLocalDraftExchange(neutral.battle.id,0,0).ok,true);
 neutral.env.advance(60000);neutral.env.Game.Conflict.applyCrowdVote(neutral.battle.id);assert.equal(neutral.battle.result,"draw");
 assert.ok(neutral.env.Game.NPC.generateReactionToMe(neutral.state.players.npc_fixture,neutral.state.me.name));assert.equal(blocks[0],"neutral");
});
