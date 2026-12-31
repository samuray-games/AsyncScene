"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){
 await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.UI?.selectMobilePanel==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function',null,{timeout:15000});
 if(!await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true)){
  const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);
 await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});
 await page.evaluate(()=>Game.UI.stopLoops?.());
}
async function checkPanel(page,key,open){
 const status=await page.evaluate(({key,open})=>({active:document.getElementById('blocks').getAttribute('data-active-tab'),collapsed:document.getElementById('blocks').hasAttribute('data-mobile-panel-collapsed'),expanded:document.querySelector('[data-mobile-tab="'+key+'"]').getAttribute('aria-expanded'),selected:document.querySelector('[data-mobile-tab="'+key+'"]').getAttribute('aria-selected')}),{key,open});
 assert.deepEqual(status,{active:key,collapsed:!open,expanded:String(open),selected:String(open)});
}
async function visibleBody(page,key){
 const sel={dm:'#dmBlock .panelBody',battles:'#battlesBody',events:'#eventsBody'}[key];
 await page.locator(sel).waitFor({state:'visible',timeout:4000});
 await page.waitForFunction(sel=>{
  const b=document.querySelector(sel),r=b.getBoundingClientRect();
  const shell=document.getElementById('mobilePanelShell').getBoundingClientRect();
  return r.height>0 && r.width>0 && r.bottom>shell.top && r.top<shell.bottom &&
   [...b.children].some(el=>{const c=el.getBoundingClientRect();return c.width>0&&c.height>0&&c.bottom>shell.top&&c.top<shell.bottom&&getComputedStyle(el).visibility!=='hidden';});
 },sel,{timeout:4000});
}
// Compare actual safe-area geometry to the already working expanded chat,
// and check that no overlay intercepts the selected tab or its content.
async function hitTarget(page,selector){
 await page.waitForFunction(selector=>{
  const node=document.querySelector(selector);if(!node)return false;
  const r=node.getBoundingClientRect(),vv=window.visualViewport;
  const left=Math.max(0,r.left),right=Math.min(window.innerWidth,r.right);
  const top=Math.max(0,r.top),bottom=Math.min(vv?.height||window.innerHeight,r.bottom);
  if(right<=left||bottom<=top)return false;
  const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
  return !!hit&&node.contains(hit);
 },selector,{timeout:4000});
}
async function fullscreen(page,key,fullChat){
 await page.waitForFunction(({key,fullChat})=>{
  const app=document.getElementById('app'),shell=document.getElementById('mobilePanelShell'),tabs=document.getElementById('mobilePanelTabs'),blocks=document.getElementById('blocks');
  const r=shell.getBoundingClientRect(),t=tabs.getBoundingClientRect(),b=blocks.getBoundingClientRect();
  const selected=document.querySelector('[data-mobile-tab="'+key+'"]');
  const chat=document.getElementById('left'),bar=document.getElementById('topBar');
  return app.hasAttribute('data-mobile-panel-focus')&&!app.hasAttribute('data-chat-focus')&&
    getComputedStyle(chat).display==='none'&&getComputedStyle(bar).display==='none'&&
    Math.abs(r.top-fullChat.y)<=3&&Math.abs(r.height-fullChat.height)<=3&&
    Math.abs(r.left-fullChat.x)<=3&&Math.abs(r.width-fullChat.width)<=3&&
    b.height>=r.height-t.height-12&&b.height>0&&t.height>=44&&
    t.top>=b.bottom-2&&t.bottom<=r.bottom+2&&
    selected?.getAttribute('aria-expanded')==='true'&&
    [...tabs.querySelectorAll('.mobilePanelTab')].every(button=>button.getBoundingClientRect().height>=44);
 },{key,fullChat},{timeout:4000});
 for(const tabKey of ['dm','battles','events'])await hitTarget(page,'[data-mobile-tab="'+tabKey+'"]');
 const panel={dm:'#dmBlock .panelBody',battles:'#battlesBody',events:'#eventsBody'}[key];
 if(key==='dm'&&!await page.locator('#dmBlock').isVisible()){
  const empty=page.locator('#mobileDmEmpty');await empty.waitFor({state:'visible',timeout:4000});
  assert.ok((await empty.innerText()).trim());await hitTarget(page,'#mobileDmEmpty');
 }else{
  await visibleBody(page,key);
  // Hit a real visible child within the selected panel, not merely its shell.
  await page.waitForFunction(selector=>{
   const body=document.querySelector(selector),bounds=document.getElementById('blocks').getBoundingClientRect();
   return [...body.children].some(el=>{
    const r=el.getBoundingClientRect(),l=Math.max(0,bounds.left,r.left),right=Math.min(innerWidth,bounds.right,r.right),
      t=Math.max(0,bounds.top,r.top),bottom=Math.min(innerHeight,bounds.bottom,r.bottom);
    if(right<=l||bottom<=t)return false;
    const hit=document.elementFromPoint((l+right)/2,(t+bottom)/2);
    return hit&&el.contains(hit);
   });
  },panel,{timeout:4000});
 }
}
async function splitAgain(page,fullChat){
 await page.waitForFunction(fullChat=>{
  const app=document.getElementById('app'),chat=document.getElementById('left'),tabs=document.getElementById('mobilePanelTabs');
  const r=chat.getBoundingClientRect(),t=tabs.getBoundingClientRect();
  return !app.hasAttribute('data-mobile-panel-focus')&&!app.hasAttribute('data-chat-focus')&&
    getComputedStyle(chat).display!=='none'&&r.height>0&&r.height<fullChat.height-44&&t.height>=44;
 },fullChat,{timeout:4000});
 for(const key of ['dm','battles','events'])await hitTarget(page,'[data-mobile-tab="'+key+'"]');
}
async function runTree(browser,tree){
 const server=serve(tree);await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',res);});const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  // This established panel suite exercises an already-known ordinary profile,
  // not the mandatory new-identity lesson; the dedicated first-entry suite tests that.
  await context.addInitScript(()=>{if(!localStorage.getItem('AsyncScene_direct_default_nickname_v1'))localStorage.setItem('AsyncScene_direct_default_nickname_v1','Existing_panel_test');});
  const page=await context.newPage();
  await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  const focus=page.locator('#chatFocusToggle'),title=page.locator('#meBar'),hint=page.locator('#chatFocusHint'),loc=page.locator('#locPill');
  assert.equal(await title.textContent(),'Площадь');assert.equal(await loc.textContent(),'Локации');
  assert.equal(await hint.textContent(),'Нажми чтобы развернуть чат');assert.ok(await hint.isVisible());
  await title.tap();assert.equal(await focus.getAttribute('aria-pressed'),'true');assert.notEqual(await page.locator('#app').getAttribute('data-chat-focus'),null);assert.equal(await hint.textContent(),'Нажми чтобы свернуть чат');assert.ok(await hint.isVisible());
  const fullChat=await page.locator('#left').boundingBox();assert.ok(fullChat&&fullChat.height>700);
  await title.tap();assert.equal(await focus.getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#app').getAttribute('data-chat-focus'),null);assert.ok(await loc.isVisible());assert.equal(await hint.isVisible(),false);await splitAgain(page,fullChat);
  await title.tap();assert.equal(await hint.isVisible(),false);await title.tap();assert.equal(await hint.isVisible(),false);
  await loc.tap();const dropdown=page.locator('#locDropdown');await dropdown.waitFor({state:'visible'});
  const alternate=dropdown.locator('button').filter({hasNotText:'Площадь'}).first();const name=await alternate.textContent();assert.ok(name);
  await alternate.tap();await page.waitForFunction(name=>document.getElementById('meBar').textContent===name,name);assert.equal(await dropdown.isVisible(),false);
  assert.equal(await loc.textContent(),'Локации');await loc.tap();await dropdown.getByRole('button',{name:'Площадь',exact:true}).tap();await page.waitForFunction(()=>document.getElementById('meBar').textContent==='Площадь');assert.equal(await dropdown.isVisible(),false);
  // Fresh ordinary profile, ambient timers already stopped by normal():
  // the empty surfaces must be tested explicitly, not merely skipped.
  await page.evaluate(()=>Game.UI.renderAll());
  assert.equal(await page.evaluate(()=>!!Game.__S.dm.open),false);
  assert.equal(await page.locator('#eventsBlock').evaluate(el=>el.classList.contains('mobile-empty-events')),true);
  const state0=await page.evaluate(()=>({points:Game.__S.me.points,rep:Game.__S.me.rep,dm:JSON.stringify(Game.__S.dm)}));
  for(const [key,id] of [['dm','mobileTabDm'],['battles','mobileTabBattles'],['events','mobileTabEvents']]){
   const button=page.locator('#'+id);
   await button.tap();await checkPanel(page,key,true);
   if(key==='dm'){
    assert.equal(await page.locator('#dmBlock').isVisible(),false);
    const empty=page.locator('#mobileDmEmpty');await empty.waitFor({state:'visible',timeout:4000});
    assert.equal(await empty.innerText(),'Пока нет личных сообщений.');
   }
   if(key==='events'){
    const empty=page.locator('#eventsBody.mobile-empty-events-body > .pill');
    await empty.waitFor({state:'visible',timeout:4000});assert.ok((await empty.innerText()).trim());
    await hitTarget(page,'#eventsBody.mobile-empty-events-body > .pill');
   }
   if(key!=='dm')await visibleBody(page,key);
   await fullscreen(page,key,fullChat);
   await button.tap();await checkPanel(page,key,false);
   if(key!=='dm')assert.equal(await page.locator(key==='battles'?'#battlesBody':'#eventsBody').isVisible(),false);
   await splitAgain(page,fullChat);
   await button.tap();await checkPanel(page,key,true);await fullscreen(page,key,fullChat);
  }
  assert.deepEqual(await page.evaluate(()=>({points:Game.__S.me.points,rep:Game.__S.me.rep,dm:JSON.stringify(Game.__S.dm)})),state0);
  await page.locator('#mobileTabEvents').tap();await checkPanel(page,'events',false);await splitAgain(page,fullChat);
  await page.evaluate(()=>Game.UI.selectMobilePanel('events'));await checkPanel(page,'events',true);
  await page.evaluate(()=>Game.UI.selectMobilePanel('events'));await checkPanel(page,'events',true);await fullscreen(page,'events',fullChat);
  // Existing archive/battle links open chat programmatically from the panel.
  await page.evaluate(()=>Game.UI.focusMobileChat());
  assert.notEqual(await page.locator('#app').getAttribute('data-chat-focus'),null);
  assert.equal(await page.locator('#app').getAttribute('data-mobile-panel-focus'),null);
  await title.waitFor({state:'visible',timeout:4000});
  const npc=await page.evaluate(()=>Object.values(Game.__S.players).find(p=>p&&p.npc&&p.role==='crowd')?.id);assert.ok(npc);
  // Real expanded chat remains usable on explicit ordinary DM navigation.
  await page.evaluate(id=>Game.UI.openDM(id),npc);assert.equal(await page.locator('#app').getAttribute('data-chat-focus'),null);await checkPanel(page,'dm',true);await page.locator('#dmBlock').waitFor({state:'visible'});await fullscreen(page,'dm',fullChat);await hitTarget(page,'#dmInput');
  const savedThread=await page.evaluate(()=>({activeId:Game.__S.dm.activeId,openIds:Game.__S.dm.openIds.slice(),open:Game.__S.dm.open}));
  await page.locator('#mobileTabDm').tap();await checkPanel(page,'dm',false);assert.equal(await page.locator('#dmBlock').isVisible(),false);await splitAgain(page,fullChat);
  await page.locator('#mobileTabDm').tap();await checkPanel(page,'dm',true);await page.locator('#dmBlock').waitFor({state:'visible'});await fullscreen(page,'dm',fullChat);assert.deepEqual(await page.evaluate(()=>({activeId:Game.__S.dm.activeId,openIds:Game.__S.dm.openIds.slice(),open:Game.__S.dm.open})),savedThread);
  await page.setViewportSize({width:1024,height:844});await page.waitForFunction(()=>document.getElementById('chatFocusToggle').disabled===true);
  assert.equal(await hint.isVisible(),false);assert.equal(await page.locator('#mobilePanelTabs').isVisible(),false);assert.equal(await page.locator('#blocks').getAttribute('data-mobile-panel-collapsed'),null);assert.equal(await page.locator('#app').getAttribute('data-mobile-panel-focus'),null);assert.ok(await title.isVisible());
  // Actual existing profile's legacy desktop preferences, set through existing
  // runtime APIs; no fake DOM and no mutating the production profile.
  // Allow the existing one-time desktop battles initialization to finish before
  // applying the user's desktop choices. It deliberately expands the first view.
  await page.evaluate(()=>Game.UI.renderAll());
  await page.evaluate(()=>{
   Game.UI.setPanelSize('dm','max');Game.UI.setPanelSize('battles','collapsed');
   Game.UI.setPanelSize('events','collapsed');Game.UI.setEventsCollapsed(true);Game.UI.renderAll();
  });
  const desktopPrefs=await page.evaluate(()=>({dm:Game.UI.getPanelSize('dm'),battles:Game.UI.getPanelSize('battles'),events:Game.UI.getPanelSize('events'),collapsed:Game.UI.getEventsCollapsed()}));
  assert.deepEqual(desktopPrefs,{dm:'max',battles:'collapsed',events:'collapsed',collapsed:true});
  await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>Game.UI.isMobilePanelMode());
  // Close any tab that was already active, then assert actual content is visible.
  for(const [key,id] of [['battles','mobileTabBattles'],['events','mobileTabEvents'],['dm','mobileTabDm']]){
   const b=page.locator('#'+id);
   if(await b.getAttribute('aria-expanded')==='true')await b.tap();
   await b.tap();await checkPanel(page,key,true);
   await page.evaluate(()=>Game.UI.renderAll());
   await visibleBody(page,key);await fullscreen(page,key,fullChat);
   if(key==='dm')assert.ok(await page.locator('#dmInput').isVisible());
   assert.equal(await page.locator('#right').evaluate(e=>e.classList.contains('has-overlay-panel')),false);
   await b.tap();await checkPanel(page,key,false);
   assert.equal(await page.locator({dm:'#dmBlock .panelBody',battles:'#battlesBody',events:'#eventsBody'}[key]).isVisible(),false);
   await splitAgain(page,fullChat);
   await b.tap();await visibleBody(page,key);await fullscreen(page,key,fullChat);
  }
  assert.deepEqual(await page.evaluate(()=>({dm:Game.UI.getPanelSize('dm'),battles:Game.UI.getPanelSize('battles'),events:Game.UI.getPanelSize('events'),collapsed:Game.UI.getEventsCollapsed()})),desktopPrefs);
  await page.setViewportSize({width:1024,height:844});
  // Wait for the actual viewport-change listener, not merely the media query.
  await page.waitForFunction(()=>!Game.UI.isMobilePanelMode()&&document.getElementById('chatFocusToggle').disabled===true&&document.getElementById('blocks').getAttribute('data-active-tab')===null);
  await page.locator('#eventsBody').waitFor({state:'hidden',timeout:1000});
  assert.deepEqual(await page.evaluate(()=>({dm:Game.UI.getPanelSize('dm'),battles:Game.UI.getPanelSize('battles'),events:Game.UI.getPanelSize('events'),collapsed:Game.UI.getEventsCollapsed()})),desktopPrefs);
  // Legacy desktop event click should genuinely reopen the content after the
  // max DM is set to normal (desktop overlay intentionally blocks other panels).
  await page.evaluate(()=>{Game.UI.setPanelSize('dm','medium');Game.UI.renderAll();});
  await page.locator('#eventsHeader .headerTitleText').click();
  await page.locator('#eventsBody').waitFor({state:'visible',timeout:4000});
  await page.setViewportSize({width:390,height:844});
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);
  assert.equal(await hint.isVisible(),false);
  await title.tap();assert.equal(await hint.isVisible(),false);
  await title.tap();assert.equal(await hint.isVisible(),false);
  console.log(tree+' CHAT_FOCUS_HINTS_ONCE_PASS');
  console.log(tree+' TAP_LOCATION_AND_PANEL_TOGGLES_PASS');
  console.log(tree+' LEGACY_PROFILE_VISIBLE_CONTENT_PASS');
  console.log(tree+' FULLSCREEN_MOBILE_PANELS_PASS');
 }finally{await context.close();await new Promise(r=>server.close(r));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
