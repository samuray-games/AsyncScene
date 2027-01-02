import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
const root=resolve(new URL('..',import.meta.url).pathname),clone=x=>JSON.parse(JSON.stringify(x));
const name='Fictional gate',key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name),nick='AsyncScene_direct_default_nickname_v1';
function fixture(tree,{store=new Map([[nick,name]]),clock=1700000000000,width=390,expanded=false,visible=true}={}){
 const listeners=new Map(),timers=new Map();let timerId=0,now=clock,screenVisible=visible;
 const attrs=new Map(expanded?[['data-chat-focus','']]:[]),app={hidden:false,hasAttribute:k=>attrs.has(k),setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),toggleAttribute(k,v){if(v)attrs.set(k,'');else attrs.delete(k);}};
 const btn={disabled:false,dataset:{},setAttribute(){},title:''},toggle={disabled:width>860,setAttribute(){},title:''},input={value:'Привет'},log={hidden:false,scrollTop:0,scrollHeight:100,clientHeight:100,getClientRects:()=>screenVisible?[{}]:[],getBoundingClientRect:()=>({width:screenVisible?300:0,height:screenVisible?300:0}),addEventListener(){}};
 const node=()=>({hidden:false,textContent:'',dataset:{},children:[],setAttribute(){},addEventListener(){},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},scrollIntoView(){},querySelector(){return null;}});
 const hint=node(),card=node();hint.hidden=true;card.hidden=true;
 const nodes={app,chatLog:log,chatFocusToggle:toggle,btnSend:btn,chatInput:input,chatFocusHint:hint,lightObCard:card};
 const document={getElementById:id=>nodes[id]||null,createElement:node};
 const S={flags:{started:false},me:{name},progress:{},battles:[],chat:[]};
 const G={__S:S,SocialConfig:{read:()=>({reason:'FLAG_OFF',enabled:false})},_ConflictEconomy:{sumPointsSnapshot:()=>({total:10})},UI:{isMobilePanelMode:()=>width<=860,pushChat:m=>S.chat.push(m),renderChatSmart(){}}};
 class FixedDate extends Date{static now(){return now;}}
 const math=Object.create(Math);math.random=()=>0;
 const ctx=vm.createContext({Game:G,document,Date:FixedDate,Math:math,setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms,due:now+ms});return timerId;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>fn(),innerWidth:width,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},addEventListener:(k,fn)=>listeners.set(k,fn)});ctx.window=ctx;
 const read=p=>readFileSync(resolve(root,tree,p),'utf8');
 for(const p of ['conflict/light-onboarding-state.js','ordinary-world.js'])vm.runInContext(read(p),ctx,{filename:p});
 const schema=G.LightOnboardingState,W=G.OrdinaryWorld;
 S.progress.lightOnboarding=schema.create(now,5);
 // Actual native state transition owner seam; surrounding fixture state and
 // economy capture/restore, clock and DOM are deliberately synthetic.
 const src=read('state.js'),a=src.indexOf('  function advanceLightOnboarding(event,value){'),b=src.indexOf('  function completeLightOnboarding(',a);assert.ok(a>=0&&b>a);
 Object.assign(ctx,{State:S,getPointsConfig:()=>({startNpc:5})});vm.runInContext(src.slice(a,b)+';globalThis.fixtureAdvance=advanceLightOnboarding;',ctx);
 function state(){return clone({me:S.me,progress:S.progress,battles:S.battles,chat:S.chat});}
 W.register('state',{capture:state,prepare:r=>schema.validRecord(r.progress.lightOnboarding,r.battles,5)?{total:10,apply(){Object.assign(S,clone(r));}}:null,advanceLightOnboarding:ctx.fixtureAdvance});
 W.register('economy',{capture:()=>({}),prepare:()=>({total:0,apply(){}})});
 const resumed=W.resumeAtBoot(name).kind;assert.ok(['missing','ready'].includes(resumed));assert.equal(W.beginSession(name).kind,'saved');S.flags.started=true;assert.equal(W.captureConfirmed().kind,'saved');
 vm.runInContext(read('ui/light-onboarding.js'),ctx);
 const mobile=read('ui/ui-mobile.js'),c=mobile.indexOf('  function setChatFocus(enabled){'),d=mobile.indexOf('  function install(){',c),h=mobile.indexOf('  function syncChatHint(){'),j=mobile.indexOf('  const isMobile =',h);assert.ok(c>=0&&d>c&&h>=0&&j>h);
 Object.assign(ctx,{isMobile:()=>width<=860,panelOpen:false,panelChatScroll:null});vm.runInContext('const chatHintSeen=new Set();let activeChatHint=null;'+mobile.slice(h,j)+mobile.slice(c,d)+';globalThis.fixtureSetChatFocus=setChatFocus;',ctx);
 // Real UI function seams; duel labels and DOM are synthetic, no settlement or browser layout claim.
 G.LocalDraftDuel={ATTACK:['a','b','c'],DEFENSE:['a','b','c'],playerLine:()=>''};
 let lowerPanelSelections=0;G.UI.selectMobilePanel=()=>{lowerPanelSelections++;ctx.fixtureSetChatFocus(false);};G.UI.focusMobileChat=()=>{ctx.fixtureSetChatFocus(true);return true;};
 const ui=G.LightOnboardingUI;assert.equal(ui.resume(()=>{}),true);
 const next=()=>{const [id,t]=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];timers.delete(id);now=t.due;t.fn();return t.ms;};
 return {S,G,W,ui,store,timers,next,btn,input,now:()=>now,advance:ms=>now+=ms,focus:ctx.fixtureSetChatFocus,visible:x=>screenVisible=x,record:()=>S.progress.lightOnboarding,ids:()=>S.chat.map(x=>x.id.slice(12)),close:()=>listeners.get('pagehide')({persisted:false}),resumed,hint,card,expanded:()=>app.hasAttribute('data-chat-focus'),lowerPanelSelections:()=>lowerPanelSelections};
}
for(const tree of ['docs','AsyncScene/Web'])test(tree+' real expand seam starts durable ten-second gate once, no collapsed progression or duplicates',()=>{
 let f=fixture(tree);assert.equal(f.next(),800);assert.equal(f.next(),800);assert.deepEqual(Array.from(f.ids()),['greeting','expand']);assert.equal(f.btn.disabled,true);assert.equal(f.timers.size,0);
 const before=f.store.get(key);assert.equal(f.W.advanceLightOnboarding('reply','раньше').kind,'unavailable');assert.equal(f.W.advanceLightOnboarding('reminder',f.now()+40000).kind,'unavailable');assert.equal(f.store.get(key),before);
 const legacy={...f.record()};delete legacy.chatExpandedAt;legacy.reminderAt=f.now()+10000;assert.equal(f.G.LightOnboardingState.validRecord(legacy,[],5),true);assert.equal(f.G.LightOnboardingState.transition(legacy,'reply','legacy').phase,'challenge');
 f.advance(40000);assert.equal(f.ui.handleReply(f.input.value),true);assert.equal(f.input.value,'Привет');assert.equal(f.record().phase,'greeting');assert.equal(f.record().chatExpandedAt,null);assert.equal(f.record().reminderAt,0);assert.equal(f.timers.size,0);
 f.close();f=fixture(tree,{store:f.store,clock:f.now()+1});assert.equal(f.resumed,'ready');assert.equal(f.timers.size,0);assert.deepEqual(Array.from(f.ids()),['greeting','expand']);
 f.focus(true);const gate=f.record().chatExpandedAt;assert.equal(gate,f.now());assert.equal(f.record().reminderAt,gate+10000);assert.equal(f.btn.disabled,false);assert.equal(f.timers.size,1);
 f.focus(false);f.advance(1000);f.focus(true);assert.equal(f.record().chatExpandedAt,gate);assert.equal(f.record().reminderAt,gate+10000);assert.equal(f.timers.size,1);
 f.close();f=fixture(tree,{store:f.store,clock:f.now()+1});assert.equal(f.resumed,'ready');assert.equal(f.record().chatExpandedAt,gate);assert.equal(f.timers.size,1);assert.equal(f.next(),8999);assert.deepEqual(Array.from(f.ids()),['greeting','expand','reminder']);assert.equal(f.record().reminded,true);assert.equal(f.timers.size,0);
 const reminderText='ну молодец, а чо не здороваешься слыш?';assert.equal(f.S.chat.find(x=>x.id==='light-ob-v1:reminder').text,reminderText);
 f.close();f=fixture(tree,{store:f.store,clock:f.now()+1});assert.equal(f.resumed,'ready');assert.equal(f.S.chat.find(x=>x.id==='light-ob-v1:reminder').text,reminderText);assert.equal(f.timers.size,0);
 // Synthetic missing-row snapshot: confirmed reminder state is retained, exercising actual reconstruction.
 f.S.chat=f.S.chat.filter(x=>x.id!=='light-ob-v1:reminder');assert.equal(f.W.captureConfirmed().kind,'saved');
 f.close();f=fixture(tree,{store:f.store,clock:f.now()+1});assert.equal(f.resumed,'ready');assert.equal(f.record().reminded,true);assert.equal(f.next(),800);assert.equal(f.S.chat.find(x=>x.id==='light-ob-v1:reminder').text,reminderText);assert.equal(f.S.chat.filter(x=>x.id==='light-ob-v1:reminder').length,1);assert.equal(f.timers.size,0);
 assert.equal(f.ui.handleReply('Привет'),true);assert.equal(f.next(),800);assert.deepEqual(Array.from(f.ids()),['greeting','expand','reminder','reply','challenge']);assert.equal(f.timers.size,0);
 const g=fixture(tree,{expanded:true});g.next();g.next();assert.equal(g.record().chatExpandedAt,g.now());assert.equal(g.ui.handleReply('Привет'),true);assert.equal(g.next(),800);assert.deepEqual(Array.from(g.ids()),['greeting','expand','reply','challenge']);assert.equal(g.timers.size,0);
 const lesson=fixture(tree,{store:new Map([[nick,name],['polemia.ui.chat-hint.v1.collapse','1']])});lesson.next();lesson.next();lesson.focus(true);assert.equal(lesson.hint.hidden,false);assert.equal(lesson.hint.textContent,'Нажми, чтобы свернуть');assert.equal(lesson.store.get('polemia.ui.chat-hint.v1.light-ob.collapse'),'1');
 lesson.focus(false);lesson.focus(true);assert.equal(lesson.hint.hidden,true);assert.equal(lesson.ui.handleReply('Привет'),true);lesson.next();assert.equal(lesson.ui.beginChallenge(lesson.G.LightOnboardingState.ID),true);assert.equal(lesson.expanded(),true);assert.equal(lesson.lowerPanelSelections(),0);assert.equal(lesson.card.hidden,false);assert.equal(lesson.hint.hidden,true);
 lesson.close();const reopened=fixture(tree,{store:lesson.store,clock:lesson.now()+1});assert.equal(reopened.resumed,'ready');assert.equal(reopened.record().phase,'choosing');assert.equal(reopened.expanded(),true);assert.equal(reopened.lowerPanelSelections(),0);assert.equal(reopened.hint.hidden,true);assert.equal(reopened.card.hidden,false);
 const desktop=fixture(tree,{width:1000,visible:false});desktop.next();desktop.next();assert.equal(desktop.timers.size,0);assert.equal(desktop.record().chatExpandedAt,null);desktop.visible(true);desktop.ui.chatFocusChanged();assert.equal(desktop.record().chatExpandedAt,desktop.now());assert.equal(desktop.timers.size,1);
});
