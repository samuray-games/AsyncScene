const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
for(const tree of ['docs','AsyncScene/Web']){
 let mobile=true;
 const ids=['mobilePanelTabs','blocks','dmBlock','battlesBlock','eventsBlock','mobileTabDm','mobileTabBattles','mobileTabEvents','app','chatFocusToggle','chatFocusHint','chatLog','startScreen','dmBlockHeader','battlesHeader','eventsHeader'];
 const nodes=new Map();
 const make=id=>({id,attrs:new Map(),classes:new Set(),listeners:{},hidden:false,inert:false,scrollTop:25,scrollHeight:1000,clientHeight:400,
  classList:{remove(x){this.owner.classes.delete(x)},contains(x){return this.owner.classes.has(x)},toggle(x,b){if(b)this.owner.classes.add(x);else this.owner.classes.delete(x)}},
  setAttribute(k,v){this.attrs.set(k,String(v))},getAttribute(k){return this.attrs.get(k)??null},removeAttribute(k){this.attrs.delete(k)},hasAttribute(k){return this.attrs.has(k)},
  toggleAttribute(k,b){if(b)this.attrs.set(k,'');else this.attrs.delete(k)},querySelectorAll(){return []},querySelector(){return {textContent:this.id}},contains(){return false},
  addEventListener(k,fn){(this.listeners[k]||=[]).push(fn)},click(){for(const fn of this.listeners.click||[])fn({stopPropagation(){},preventDefault(){}})},focus(){this.focused=true}
 });
 for(const id of ids){const n=make(id);n.classList.owner=n;nodes.set(id,n)}
 const doc={readyState:'complete',getElementById:id=>nodes.get(id)||null,querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}};
 let layout=0;const S={dm:{open:true,activeId:'test',logs:{test:['fixture history']}},flags:{marker:true}};
 const pref=new Map();
 const win={localStorage:{getItem:k=>pref.get(k)||null,setItem:(k,v)=>pref.set(k,v)},Game:{UI:{ensureMobilePinnedChatLayout(){layout++}},__S:S},innerWidth:390,matchMedia:()=>({matches:mobile,addEventListener(){}}),requestAnimationFrame:fn=>fn(),addEventListener(k,fn){this.listeners[k]=fn},listeners:{}};
 const boot=()=>vm.runInNewContext(fs.readFileSync(path.join(tree,'ui/ui-mobile.js'),'utf8'),{window:win,document:doc,Date,Math,Number,String,Object,Array,Map,Set});boot();
 const get=id=>nodes.get(id),collapsed=()=>get('blocks').hasAttribute('data-mobile-panel-collapsed'),active=()=>get('blocks').getAttribute('data-active-tab');
 const state=JSON.stringify(S),panelFocused=()=>get('app').hasAttribute('data-mobile-panel-focus');
 assert.equal(collapsed(),true);assert.equal(active(),'dm');assert.equal(panelFocused(),false);
 assert.equal(get('chatFocusHint').hidden,true);assert.equal(pref.size,0);
 get('startScreen').hidden=true;win.listeners['stage7:player-entered-game']();
 assert.equal(get('chatFocusHint').textContent,'Нажми чтобы развернуть чат');assert.equal(get('chatFocusHint').hidden,false);
 for(const [key,btn,panel] of [['dm','mobileTabDm','dmBlock'],['battles','mobileTabBattles','battlesBlock'],['events','mobileTabEvents','eventsBlock']]){
  get(btn).click();assert.equal(active(),key);assert.equal(collapsed(),false);assert.equal(panelFocused(),true);assert.equal(get(panel).getAttribute('aria-hidden'),'false');assert.equal(get(panel).inert,false);
  get(btn).click();assert.equal(collapsed(),true);assert.equal(panelFocused(),false);assert.equal(get(panel).getAttribute('aria-hidden'),'true');assert.equal(get(panel).inert,true);
  get(btn).click();assert.equal(collapsed(),false);assert.equal(panelFocused(),true);assert.equal(active(),key);
 }
 win.Game.UI.selectMobilePanel('events');assert.equal(collapsed(),false);
 get('mobileTabEvents').click();assert.equal(collapsed(),true);
 assert.equal(win.Game.UI.selectMobilePanel('events'),true);assert.equal(collapsed(),false);
 assert.equal(win.Game.UI.selectMobilePanel('events'),false);assert.equal(collapsed(),false);
 const toggle=get('chatFocusToggle'),app=get('app');
 toggle.click();assert.ok(app.hasAttribute('data-chat-focus'));assert.equal(panelFocused(),false);assert.equal(collapsed(),true);assert.equal(toggle.getAttribute('aria-pressed'),'true');assert.equal(get('chatFocusHint').hidden,false);assert.equal(get('chatFocusHint').textContent,'Нажми чтобы свернуть чат');assert.equal(get('chatLog').scrollTop,25);
 toggle.click();assert.equal(app.hasAttribute('data-chat-focus'),false);assert.equal(toggle.getAttribute('aria-pressed'),'false');assert.equal(get('chatFocusHint').hidden,true);
 assert.equal(pref.size,2);toggle.click();assert.equal(get('chatFocusHint').hidden,true);toggle.click();assert.equal(get('chatFocusHint').hidden,true);
 win.Game.UI.focusMobileChat();assert.ok(app.hasAttribute('data-chat-focus'));
 assert.equal(win.Game.UI.selectMobilePanel('events'),true);assert.equal(app.hasAttribute('data-chat-focus'),false);assert.equal(collapsed(),false);assert.equal(panelFocused(),true);
 win.Game.UI.focusMobileChat();assert.ok(app.hasAttribute('data-chat-focus'));assert.equal(panelFocused(),false);assert.equal(collapsed(),true);
 mobile=false;win.innerWidth=1024;win.listeners.resize();assert.equal(app.hasAttribute('data-chat-focus'),false);assert.equal(toggle.disabled,true);assert.equal(get('blocks').hasAttribute('data-active-tab'),false);assert.equal(collapsed(),false);assert.equal(get('dmBlock').inert,false);assert.equal(panelFocused(),false);
 mobile=true;win.innerWidth=390;win.listeners.resize();assert.equal(toggle.disabled,false);
 assert.equal(JSON.stringify(S),state);assert.ok(layout>0);
 // Simulate a new mount with a fresh DOM and the same device preference.
 for(const id of ids){const n=make(id);n.classList.owner=n;nodes.set(id,n)}
 get('startScreen').hidden=true;boot();
 assert.equal(get('chatFocusHint').hidden,true);get('chatFocusToggle').click();assert.equal(get('chatFocusHint').hidden,true);
 get('chatFocusToggle').click();assert.equal(get('chatFocusHint').hidden,true);
 // Storage unavailable: page-local fallback still never repeats either hint.
 for(const id of ids){const n=make(id);n.classList.owner=n;nodes.set(id,n)}
 win.localStorage={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
 get('startScreen').hidden=true;boot();assert.equal(get('chatFocusHint').hidden,false);
 get('chatFocusToggle').click();assert.equal(get('chatFocusHint').hidden,false);
 get('chatFocusToggle').click();assert.equal(get('chatFocusHint').hidden,true);
 get('chatFocusToggle').click();assert.equal(get('chatFocusHint').hidden,true);
 assert.equal(JSON.stringify(S),state);
 console.log(tree+' TAP_MOBILE_PANEL_STATE_PASS');
}
