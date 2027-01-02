import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const trees=["docs","AsyncScene/Web"];
const read=(tree,name)=>fs.readFileSync(path.join(root,tree,name),"utf8");
test("ordinary NPC chat UI mirrors are byte-identical",()=>assert.equal(read(trees[0],"ui/ui-chat.js"),read(trees[1],"ui/ui-chat.js")));

for(const tree of trees){
const run=(name,fn)=>test(tree+" / "+name,fn);
const chatSource=read(tree,"ui/ui-chat.js");
const ruleSource=read(tree,"conflict/local-draft-duel.js");
const localUiSource=read(tree,"ui/ui-local-draft-duel.js");
const battlesSource=read(tree,"ui/ui-battles.js");
class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.className = "";
    this.dataset = {};
    this.children = [];
    this.parentNode = null;
    this.style = {};
    this.attributes = {};
    this.listeners = {};
    this.scrollTop = 0;
    this.clientHeight = 100;
    this._innerHTML = "";
    this._textContent = "";
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name),
      add: (...names) => {
        const all = new Set(this.className.split(/\s+/).filter(Boolean));
        names.forEach(name => all.add(name));
        this.className = [...all].join(" ");
      },
      remove: (...names) => {
        const removed = new Set(names);
        this.className = this.className.split(/\s+/).filter(name => name && !removed.has(name)).join(" ");
      },
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !this.classList.contains(name) : !!force;
        this.classList[shouldAdd ? "add" : "remove"](name);
        return shouldAdd;
      },
    };
  }
  get scrollHeight() {
    // Only scroll-specific tests opt into synthetic nested host height.
    if(this.useLayoutModel)return this.children.reduce((height,child)=>height+
      (child.classList.contains("inlineNpcChatDuel")?(child.children.length?500:0):100),0);
    return this.children.length*100;
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value);
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }
  get textContent() { return this._textContent; }
  set textContent(value) { this._textContent = String(value); }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.children.push(child);
    child.parentNode = this;
    return child;
  }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = before == null ? -1 : this.children.indexOf(before);
    if (index < 0) this.children.push(child);
    else this.children.splice(index, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index >= 0) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  get isConnected(){let node=this;while(node.parentNode)node=node.parentNode;return node.tagName==="BODY";}
  setAttribute(name,value){this.attributes[name]=String(value);}
  getAttribute(name){return this.attributes[name]??null;}
  querySelectorAll(selector){const out=[];const visit=node=>{for(const child of node.children){if(child.tagName===selector.toUpperCase()||(selector.startsWith(".")&&child.classList.contains(selector.slice(1))))out.push(child);visit(child);}};visit(this);return out;}
  replaceChildren(...children){this.innerHTML="";for(const child of children)this.appendChild(child);}
  scrollIntoView(){this.scrolled=true;}
  append(...items){items.forEach(item=>this.appendChild(item));}
  insertAdjacentElement(position,item){if(position==="afterend")this.after(item);return item;}
  after(item){if(this.parentNode){const i=this.parentNode.children.indexOf(this);this.parentNode.insertBefore(item,this.parentNode.children[i+1]||null);}}
  focus(){this.focused=true;}
  querySelector(selector){
    for(const child of this.children){
      if(child.tagName===selector.toUpperCase() || (selector.startsWith(".")&&child.classList.contains(selector.slice(1))))return child;
      const found=child.querySelector(selector);if(found)return found;
    }return null;
  }
  contains(target) {
    if (this === target) return true;
    return this.children.some(child => child.contains(target));
  }
  addEventListener(type, listener) {
    (this.listeners[type] ||= []).push(listener);
  }
}

function findMatching(root,predicate){
 if(predicate(root))return root;
 for(const child of root.children){const found=findMatching(child,predicate);if(found)return found;}
 return null;
}
function makeMessage(id, text = id, extra = {}) {
  return {id, speakerId: "player-1", name: "Player", text, t: "12:00", ...extra};
}

function makeRig(initialState,{fullRenderer=true}={}) {
  const chatLog = new FakeElement("div");
  chatLog.id = "chatLog";
  const document = {
    activeElement: null,
    body: new FakeElement("body"),
    createElement: tag => new FakeElement(tag),
    getElementById: id => id === "chatLog" ? chatLog : findMatching(chatLog,node=> node.id===id),
    addEventListener() {},
  };
  document.body.appendChild(chatLog);
  for(const id of ["battlesBlock","battlesBody","battleCount"]){
    const node=new FakeElement("div");node.id=id;document.body.appendChild(node);
  }
  document.getElementById=id=>findMatching(document.body,n=>n.id===id);
  const state=initialState;
  const opened = [];
  let pointerHeld = false;
  const UI = {
    S: state,
    $: id => document.getElementById(id),
    escapeHtml: value => String(value ?? ""),
    nameHTMLWithPill: value => String(value ?? ""),
    isDevBalanceEnabled: () => true,
    isLocalDuelPointerHeld: () => pointerHeld || document.activeElement?.classList.contains("localDraftPhraseEditor") === true,
    openDMBySpeakerId: id => opened.push(id),
    openDMByName: name => opened.push(name),
    requestRenderAll() {},
    pushChat(message){state.chat.push({...message,t:"12:00"});},
  };
  const Game = {UI, __S: state, Data: {t: key => key}};
  vm.runInNewContext(chatSource, {
    window: {Game},
    document,
    setTimeout: () => 0,
    clearTimeout() {},
    console,
  });
  const localContext={window:{Game},document,setTimeout:()=>0,clearTimeout(){}};
  vm.runInNewContext(ruleSource,localContext);
  vm.runInNewContext(localUiSource,localContext);
  if(fullRenderer)vm.runInNewContext(battlesSource,localContext);
  return {
    chatLog,
    document,
    state,
    Game,
    UI,
    opened,
    setPointerHeld(value) { pointerHeld = value; },
  };
}


function makeBattle(incoming=true){
 const world={Game:{}};
 vm.runInNewContext(ruleSource,{window:world});
 const exchange=world.Game.LocalDraftDuel.reveal(incoming?0:2,0,incoming);
 return {id:"npc-battle-demo",fromThem:incoming,opponentId:"npc_fixture",localDraftMode:"two-role-v1",status:"finished",finished:true,resolved:true,result:exchange.verdict,localDraftExchange:JSON.parse(JSON.stringify(exchange))};
}
const count=(root,classname)=>root.children.filter(e=>e.classList.contains(classname)).length;
function restoredState({incoming=true,anchor=true,keepMessage=true,finished=true,correctNpc=true,legacy=false}={}){
 const battle=makeBattle(incoming);
 const origin=incoming?"npc-invite-"+battle.id:"npc-message";
 if(anchor)battle.localChatAnchor={messageId:origin,targetId:"npc_fixture"};
 if(!finished){battle.finished=false;battle.resolved=false;battle.status="pickAttack";battle.localDraftExchange=null;}
 const npc={id:"npc_fixture",name:"Книголюб",npc:true,role:correctNpc?"crowd":"bandit"};
 const message=makeMessage(origin,"Исходная реплика",{speakerId:npc.id,name:npc.name,
   sourceTag:incoming&&legacy?"local_draft_invite":"ambient_npc_chat"});
 const chat=keepMessage?[message]:[];
 chat.push(makeMessage("next","Обычный разговор",{speakerId:"npc_fixture",name:npc.name}));
 return {battle,npc,chat,state:{chat,battles:[battle],players:{npc_fixture:npc},me:{id:"me",name:"Сосед"}}};
}


const makeChatRig=state=>makeRig(state,{fullRenderer:false});
run("original session keeps one ordinary inline host and result link after new messages",()=>{
 const battle=makeBattle(),npc={id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd"};
 const state={chat:[],battles:[battle],players:{npc_fixture:npc},me:{id:"me",name:"Сосед"}};
 const rig=makeChatRig(state);
 assert.equal(rig.UI.showIncomingLocalDraftDuelInChat(battle,npc),true);
 const host=rig.UI.getInlineNpcChatDuelHost(battle.id);
 assert.ok(host);
 for(let i=0;i<3;i++){
  state.chat.push(makeMessage("message-"+i,"Обычная реплика",{speakerId:"npc_fixture",name:"Книголюб"}));
  rig.UI.renderChatSmart();
  assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),1);
  assert.equal(count(rig.chatLog,"inlineDuelNotice"),1);
  assert.equal(rig.UI.getInlineNpcChatDuelHost(battle.id),host);
 }
});
run("fresh chat receives simulated saved ordinary state and should restore inline host and result link",()=>{
 const battle=makeBattle(),npc={id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd"};
 const state={chat:[],battles:[battle],players:{npc_fixture:npc},me:{id:"me",name:"Сосед"}};
 const before=makeChatRig(state);
 before.UI.showIncomingLocalDraftDuelInChat(battle,npc);
 state.chat.push(makeMessage("message-after","Обычная реплика",{speakerId:"npc_fixture",name:"Книголюб"}));
 const simulatedSnapshot=JSON.stringify(state);
 const fresh=makeChatRig(JSON.parse(simulatedSnapshot));
 fresh.UI.renderChatSmart();
 assert.equal(count(fresh.chatLog,"inlineNpcChatDuel"),1,"exactly one saved ordinary chat host");
 assert.equal(count(fresh.chatLog,"inlineDuelNotice"),1,"exactly one result link");
});

for(const mode of [
 {name:"saved outgoing with anchor",incoming:false,anchor:true,keepMessage:true},
 {name:"saved incoming with anchor",incoming:true,anchor:true,keepMessage:true},
 {name:"saved outgoing aged out",incoming:false,anchor:true,keepMessage:false},
 {name:"legacy incoming exact invite",incoming:true,anchor:false,legacy:true},
]){
 run(mode.name+" restore one host, real local result rendering and link",()=>{
  const {state,battle}=restoredState(mode),snapshot=JSON.stringify(state);const rig=makeChatRig(state);
  for(let repeat=0;repeat<3;repeat++){
   rig.UI.renderChatSmart();
   assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),1);
   assert.equal(count(rig.chatLog,"inlineDuelNotice"),1);
   const host=rig.UI.getInlineNpcChatDuelHost(battle.id);
   rig.UI.prepareInlineNpcChatDuelHosts();
   const card=new FakeElement("div");
   host.appendChild(card);
   assert.equal(rig.UI.renderLocalDraftDuel(card,battle,"Книголюб"),true);
   const resultId=rig.UI.localDraftDuelResultId(battle.id);
   const result=findMatching(host,node=>node.id===resultId);
   assert.ok(result);
   assert.equal(result.children[0].textContent,"Победитель боя: Сосед");
   const notice=rig.chatLog.children.find(e=>e.classList.contains("inlineDuelNotice"));
   assert.equal(notice.href,"#"+resultId);
   notice.onclick({preventDefault(){}});
   assert.equal(result.scrolled,true);
   assert.equal(result.children[0].focused,true);
   assert.equal(JSON.stringify(state),snapshot,"rendering must not change saved data");
  }
 });
}
for(const mode of [
 {name:"unmarked old outgoing",incoming:false,anchor:false},
 {name:"unmarked incoming without exact invitation",anchor:false,legacy:false},
 {name:"unfinished game",finished:false},
 {name:"different NPC role",correctNpc:false}
]){
 run(mode.name+" does not invent a restored host",()=>{
  const {state}=restoredState(mode);const rig=makeChatRig(state);rig.UI.renderChatSmart();
  assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),0);
  assert.equal(count(rig.chatLog,"inlineDuelNotice"),0);
 });
}
run("mismatched explicit anchor does not restore a card",()=>{
 const {state,battle}=restoredState();battle.localChatAnchor.targetId="some-other-npc";
 const rig=makeChatRig(state);rig.UI.renderChatSmart();
 assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),0);
});
run("removed saved battle does not leave stale host or link",()=>{
 const {state}=restoredState();const rig=makeChatRig(state);rig.UI.renderChatSmart();
 assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),1);
 state.battles=[];rig.UI.renderChatSmart();
 assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),0);
 assert.equal(count(rig.chatLog,"inlineDuelNotice"),0);
});

run("normal outgoing bubble and Вызвать remember canonical chat anchor before supplied restore",()=>{
 const npc={id:"npc_fixture",name:"Книголюб",npc:true,role:"crowd"};
 const ready=makeBattle(false),battle={...ready,fromThem:false,finished:false,resolved:false,status:"pickAttack",localDraftExchange:null,result:null};
 const state={chat:[makeMessage("original-outgoing","Реплика",{speakerId:npc.id,name:npc.name})],battles:[],players:{npc_fixture:npc},me:{id:"me",name:"Сосед"}};
 const rig=makeChatRig(state);
 rig.UI.canStartOrdinaryNpcChatChallenge=id=>id===npc.id;
 // Fixture ordinary challenge adapter hands the exact canonical battle to the real chat callback.
 rig.UI.startOrdinaryNpcChatChallenge=id=>{assert.equal(id,npc.id);state.battles.push(battle);return {ok:true,battle};};
 rig.UI.renderChatSmart();
 const event={preventDefault(){},stopPropagation(){}};
 rig.chatLog.children[0].onclick(event);
 const menu=rig.document.body.children.find(node=>node.classList.contains("chatChallengeMenu"));
 assert.ok(menu);
 const phrase=menu.querySelector(".chatChallengePhrase");
 assert.deepEqual(phrase.children.map(x=>[x.tagName,x.textContent]),[["BUTTON","Вызвать"],["SPAN","«Книголюб» на спор!"]]);
 findMatching(menu,node=>node.dataset.chatChallengeAction==="confirm").onclick(event);
 assert.deepEqual(JSON.parse(JSON.stringify(state.battles[0].localChatAnchor)),{messageId:"original-outgoing",targetId:npc.id});
 Object.assign(battle,{finished:true,resolved:true,status:"finished",result:ready.result,localDraftExchange:ready.localDraftExchange});
 const restored=makeChatRig(JSON.parse(JSON.stringify(state)));restored.UI.renderChatSmart();
 assert.equal(count(restored.chatLog,"inlineNpcChatDuel"),1);
 assert.equal(count(restored.chatLog,"inlineDuelNotice"),1);
});
run("ordinary challenge menu uses visible names, adjacent real button and literal fallback; handlers remain separate",()=>{
 const event={preventDefault(){},stopPropagation(){}};
 for(const [name,caption] of [["Слабак","Слабака на спор!"],["Королева","Королеву на спор!"],["Владимир Иванович","Владимира Ивановича на спор!"],["Необычный  <ник>✨","«Необычный  <ник>✨» на спор!"]]){
  const npc={id:"npc_fixture",name,npc:true,role:"crowd"},state={chat:[makeMessage("ordinary-caption","Реплика",{speakerId:npc.id,name})],battles:[],players:{npc_fixture:npc},me:{id:"me",name:"Сосед"}};
  const rig=makeChatRig(state),before=JSON.stringify(state);
  rig.UI.canStartOrdinaryNpcChatChallenge=id=>id===npc.id;
  let starts=0;rig.UI.startOrdinaryNpcChatChallenge=()=>{starts++;return {ok:false};};
  const menu=()=>rig.document.body.children.find(node=>node.classList.contains("chatChallengeMenu"));
  rig.UI.renderChatSmart();rig.chatLog.children[0].onclick(event);
  const phrase=menu().querySelector(".chatChallengePhrase"),actions=menu().querySelector(".chatChallengeActions");
  assert.deepEqual(phrase.children.map(x=>[x.tagName,x.textContent]),[["BUTTON","Вызвать"],["SPAN",caption]]);
  assert.deepEqual(actions.children.map(x=>[x.tagName,x.textContent]),[["BUTTON","Личка"],["BUTTON","×"]]);
  assert.equal(phrase.children[1].innerHTML,"");assert.equal(menu().style.flexWrap,"wrap");
  assert.ok(phrase.children[0].style.cssText.includes("min-height:44px"));assert.equal(phrase.children[0].style.minWidth,"44px");
  assert.equal(actions.children[0].style.minHeight,"44px");assert.equal(actions.children[0].style.minWidth,"44px");
  assert.ok(actions.children[1].style.cssText.includes("min-width:44px;min-height:44px"));
  assert.ok(phrase.children[1].style.cssText.includes("overflow-wrap:anywhere"));
  actions.children[1].onclick(event);assert.equal(menu(),undefined);assert.equal(starts,0);assert.deepEqual(rig.opened,[]);
  rig.chatLog.children[0].onclick(event);menu().querySelector(".chatChallengeActions").children[0].onclick(event);
  assert.deepEqual(rig.opened,[npc.id]);assert.equal(starts,0);assert.equal(JSON.stringify(state),before);
 }
 // The approved lesson remains the original three direct siblings, no ordinary DM.
 const guide="npc_light_onboarding_rayhan",state={chat:[makeMessage("training-caption","Реплика",{speakerId:guide,name:"Райхан"})],battles:[],players:{},me:{id:"me",name:"Сосед"}};
 const rig=makeChatRig(state);let calls=0;
 rig.Game.LightOnboardingUI={active:()=>true,canChallenge:id=>id===guide,beginChallenge:id=>{assert.equal(id,guide);calls++;return true;}};
 rig.UI.renderChatSmart();rig.chatLog.children[0].onclick(event);
 const menu=rig.document.body.children.find(node=>node.classList.contains("chatChallengeMenu"));
 assert.deepEqual(menu.children.map(x=>[x.tagName,x.textContent]),[["BUTTON","Вызвать"],["SPAN","Райхана на спор!"],["BUTTON","×"]]);
 menu.children[0].onclick(event);assert.equal(calls,1);assert.deepEqual(rig.opened,[]);
});
for(const mode of [
 {name:"saved incoming",incoming:true},
 {name:"saved outgoing",incoming:false},
 {name:"outgoing original message aged out",incoming:false,keepMessage:false},
 {name:"exact legacy incoming",anchor:false,legacy:true}
])run(mode.name+": actual chat and battles renderers mount the saved result once",()=>{
 const {state,battle}=restoredState(mode);const rig=makeRig(state);
 state.flags={battlesSize:"medium"};
 const snapshot=JSON.stringify(state);
 for(let i=0;i<3;i++){
  // This is the ordinary renderAll pair and its existing in-progress flag.
  rig.UI.__renderAllRunning=true;
  rig.UI.renderChatSmart();
  rig.UI.renderBattles();
  rig.UI.__renderAllRunning=false;
  const host=rig.UI.getInlineNpcChatDuelHost(battle.id);
  assert.ok(host);
  const result=host.querySelector(".localDraftResult");
  assert.ok(result,"real battle renderer mounted the result");
  assert.equal(result.children[0].textContent,"Победитель боя: Сосед");
  assert.equal(host.querySelectorAll(".battleCard").length,1);
  assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),1);
  assert.equal(count(rig.chatLog,"inlineDuelNotice"),1);
  assert.equal(rig.document.body.querySelectorAll(".localDraftResult").length,1);
  const link=rig.chatLog.children.find(n=>n.classList.contains("inlineDuelNotice"));
  link.onclick({preventDefault(){}});
  assert.equal(result.children[0].focused,true);
  assert.equal(JSON.stringify(state),snapshot);
 }
});

run("real ordinary renderer does not leave a ghost card or link when battle is removed",()=>{
 const {state}=restoredState();const rig=makeRig(state);
 rig.UI.renderChatSmart();rig.UI.renderBattles();assert.equal(rig.document.body.querySelectorAll(".localDraftResult").length,1);
 state.battles=[];rig.UI.renderChatSmart();rig.UI.renderBattles();
 assert.equal(count(rig.chatLog,"inlineNpcChatDuel"),0);assert.equal(count(rig.chatLog,"inlineDuelNotice"),0);
 assert.equal(rig.document.body.querySelectorAll(".localDraftResult").length,0);
});

run("standalone actual chat render fills new host via real battle renderer",()=>{
 const {state,battle}=restoredState(),rig=makeRig(state);
 const original=rig.UI.renderBattles;let calls=0;
 rig.UI.renderBattles=()=>{calls++;return original();};
 assert.equal(calls,0);
 rig.UI.renderChatSmart();
 const host=rig.UI.getInlineNpcChatDuelHost(battle.id);assert.ok(host);
 assert.equal(host.querySelectorAll(".localDraftResult").length,1);
 assert.equal(calls,1);
 rig.UI.renderChatSmart();assert.equal(calls,1);
 assert.equal(host.querySelectorAll(".localDraftResult").length,1);
});
run("full renderAll flag avoids invoking real battle renderer twice",()=>{
 const {state,battle}=restoredState(),rig=makeRig(state);
 let calls=0;const original=rig.UI.renderBattles;
 rig.UI.renderBattles=()=>{calls++;return original();};
 rig.UI.__renderAllRunning=true;
 rig.UI.renderChatSmart();assert.equal(calls,0);
 rig.UI.renderBattles();rig.UI.__renderAllRunning=false;
 assert.equal(calls,1);
 assert.equal(rig.UI.getInlineNpcChatDuelHost(battle.id).querySelectorAll(".localDraftResult").length,1);
});
run("standalone chat restore keeps existing bottom-follow after host is filled",()=>{
 const {state}=restoredState();const rig=makeRig(state);
 rig.UI.renderChatSmart();
 // Model a fresh restore after old messages have been laid out, and ensure near-bottom at entry.
 const fresh=makeRig(JSON.parse(JSON.stringify(state)));fresh.chatLog.useLayoutModel=true;
 const oldRow=new FakeElement("div");oldRow.className="bubble";
 fresh.chatLog.appendChild(oldRow);
 fresh.chatLog.scrollTop=0;
 fresh.UI.renderChatSmart();
 assert.equal(fresh.chatLog.querySelectorAll(".localDraftResult").length,1);
 assert.ok(fresh.chatLog.scrollTop >= fresh.chatLog.scrollHeight-fresh.chatLog.clientHeight,
   "bottom-follow must be computed after the newly restored card has its height");
});
run("standalone restoration above old chat keeps upward scroll anchored in height model",()=>{
 const {state}=restoredState({incoming:false,keepMessage:false});
 // Old origin aged out, so restored host uses existing fallback before remaining chat.
 for(let i=0;i<4;i++)state.chat.push(makeMessage("more-"+i,"Обычная реплика",{speakerId:"npc_fixture",name:"Книголюб"}));
 const rig=makeRig(state);rig.chatLog.useLayoutModel=true;
 const ordinaryRows=state.chat.map(m=>{const e=new FakeElement("div");e.className="bubble";e.dataset.msgId=m.id;e.dataset.speakerId=m.speakerId;return e;});
 for(const row of ordinaryRows)rig.chatLog.appendChild(row);
 rig.chatLog.scrollTop=150;
 const beforeHeight=rig.chatLog.scrollHeight;
 // Normal scroll event distinguishes reading older messages from bottom follow.
 for(const callback of rig.chatLog.listeners.scroll || [])callback();
 rig.UI.renderChatSmart();
 const added=rig.chatLog.scrollHeight-beforeHeight;
 assert.ok(added>0);
 assert.equal(rig.chatLog.children[0].classList.contains("inlineNpcChatDuel"),true);
 assert.equal(rig.chatLog.querySelectorAll(".localDraftResult").length,1);
 assert.equal(rig.chatLog.scrollTop,150+added);
});

function eventFixture(eventPresent=true,id="ordinary_61__62"){
 const state={me:{name:"Сосед",id:"me"},players:{},battles:[],flags:{},
  events:eventPresent?[{id,type:"ordinary",category:"ordinary"}]:[],
  chat:[{id:"event-message",name:"Система",text:"Обычное событие",t:"12:00",system:true,isSystem:true,eventId:id,action:"event"}]};
 const rig=makeChatRig(state),navigation=[];
 rig.UI.openEventsPanel=()=>navigation.push("open");
 rig.UI.selectEvent=id=>navigation.push(id);
 rig.UI.scrollToEvent=id=>navigation.push("scroll:"+id);
 rig.UI.renderChatSmart();
 const bubble=findMatching(rig.chatLog,node=>node.dataset.msgId==="event-message");
 assert.ok(bubble);
 return {rig,bubble,navigation,state};
}
run("current generic ordinary event retains existing navigation",()=>{
 const {bubble,navigation,state}=eventFixture();
 assert.equal(bubble.querySelector(".chatOrdinaryEventUnavailable"),null);
 bubble.onclick({});
 assert.deepEqual(navigation,["open","ordinary_61__62","scroll:ordinary_61__62"]);
 assert.equal(state.flags.selectedEventId,"ordinary_61__62");
});
run("aged-out ordinary link retains message and does not navigate to nonexistent event",()=>{
 const {bubble,navigation,state}=eventFixture(false);
 assert.equal(bubble.querySelector(".chatOrdinaryEventUnavailable").textContent,"Событие больше недоступно");
 assert.ok(bubble.innerHTML.includes("Обычное событие"));
 bubble.onclick({});bubble.onclick({});
 assert.deepEqual(navigation,[]);
 assert.equal(state.flags.selectedEventId,undefined);
 assert.equal(bubble.querySelectorAll(".chatOrdinaryEventUnavailable").length,1);
});
run("ordinary event removed after initial render is checked on tap",()=>{
 const {bubble,navigation,state}=eventFixture();
 state.events=[];
 bubble.onclick({});
 assert.equal(bubble.querySelector(".chatOrdinaryEventUnavailable").textContent,"Событие больше недоступно");
 assert.deepEqual(navigation,[]);
});
run("nonordinary event navigation unchanged",()=>{
 const {bubble,navigation}=eventFixture(false,"legacy-draw-id");
 bubble.onclick({});
 assert.deepEqual(navigation,["open","legacy-draw-id","scroll:legacy-draw-id"]);
});

run("ordinary event label tracks full normal rerenders: current, aged, current",()=>{
 const {rig,state}=eventFixture();
 const original=state.events[0];
 state.events=[];
 rig.UI.renderChatSmart();
 const find=()=>findMatching(rig.chatLog,node=>node.dataset.msgId==="event-message");
 assert.equal(find().querySelectorAll(".chatOrdinaryEventUnavailable").length,1);
 state.events=[original];
 rig.UI.renderChatSmart();
 assert.equal(find().querySelector(".chatOrdinaryEventUnavailable"),null);
});

run("current ordinary event exposes one native button, activating once without propagation",()=>{
 const {bubble,navigation}=eventFixture();
 const buttons=bubble.querySelectorAll(".chatOrdinaryEventLink");
 assert.equal(buttons.length,1);
 const button=buttons[0];
 assert.equal(button.tagName,"BUTTON");assert.equal(button.type,"button");
 assert.equal(button.textContent,"К событию");
 let stopped=0;button.onclick({stopPropagation(){stopped++;}});
 assert.equal(stopped,1);
 assert.deepEqual(navigation,["open","ordinary_61__62","scroll:ordinary_61__62"]);
});
run("stale native button changes to an unavailable status on activation, without navigation",()=>{
 const {rig,bubble,navigation,state}=eventFixture();
 const button=bubble.querySelector(".chatOrdinaryEventLink");
 rig.document.activeElement=button;
 state.events=[];
 button.onclick({stopPropagation(){}});
 assert.deepEqual(navigation,[]);
 assert.equal(bubble.querySelector(".chatOrdinaryEventLink"),null);
 const status=bubble.querySelector(".chatOrdinaryEventUnavailable");
 assert.equal(status.getAttribute("role"),"status");
 assert.equal(status.getAttribute("tabindex"),"-1");
 assert.equal(status.focused,true);
});

}
