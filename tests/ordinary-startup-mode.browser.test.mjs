// Isolated full ordinary game: gameplay preference only, unavailable network
// boundary before local world boot. No real account, route or server binding.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium} from 'playwright';
const root=process.env.POLEMIA_REPO||fileURLToPath(new URL('../',import.meta.url));
const ids=['mePoints','meRep','meWins','meInfluence'];
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2','.ttf':'font/ttf'};
function serve(tree){const base=path.resolve(root,tree);return createServer((req,res)=>{
 let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch{return res.writeHead(400).end();}
 if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';
 if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();
 const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));
 if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
 try{const content=readFileSync(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(content);}catch{if(!res.headersSent)res.writeHead(404);res.end();}
});}
async function normal(page){
 await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.TacticalCombatV1?.resolve==='function'&&typeof Game?.Events?.tick==='function',null,{timeout:15000});
 if(!await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true)){
  const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);
 assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
 assert.equal(await page.evaluate(()=>Game.LightOnboardingUI?.active?.()===true),false,'existing ordinary fixture must not run first lesson');
 await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});
}
const readLocal=page=>page.evaluate(()=>{const s=Game.__S;return {points:s.me.points,rep:s.rep,wins:s.me.wins,influence:s.me.influence};});
const pref='AsyncScene_ordinary_gameplay_mode_preference_v1';
const binary=process.env.CHROMIUM;assert.ok(binary);
const browser=await chromium.launch({executablePath:binary,headless:true});
async function blocked(page,key){
 const notice=page.locator('#ordinaryNetworkUnavailable');await notice.waitFor({state:'visible',timeout:15000});
 assert.ok((await notice.innerText()).includes('Сетевой режим пока недоступен'));
 await page.waitForFunction(()=>document.documentElement.classList.contains('ordinary-network-entry-ready'));
 for(const id of ids){const el=page.locator('#'+id);assert.equal(await el.textContent(),'—');if(id==='meInfluence')await el.waitFor({state:'hidden',timeout:10000});else await el.waitFor({state:'visible',timeout:10000});}
 assert.equal(await page.locator('#argTierPill').innerText(),'Твой тон: —');
 const info=await page.evaluate(({pref,key})=>({preference:localStorage.getItem(pref),raw:localStorage.getItem(key),mode:Game.OrdinaryProgressMode,
 started:Game.__S?.flags?.started===true||Game.__S?.isStarted===true,
 capture:Game.OrdinaryWorld.captureStatus(),boot:window.__uiBootDiagLines||[],inert:document.getElementById('app').inert}),{pref,key});
 assert.equal(info.preference,'server-owned');assert.equal(info.mode,'server-owned');assert.equal(info.started,false);assert.equal(info.capture,null);
 assert.ok(info.boot.some(x=>x.includes('ORDINARY_NETWORK_ENTRY_UNAVAILABLE')));assert.ok(info.boot.every(x=>!x.includes('DIRECT_GAME_ENTRY_STARTED')));
 assert.equal(info.inert,true);assert.ok(info.raw);assert.equal(JSON.parse(info.raw).dirty,false);
 return info.raw;
}

 // Actual browser DOM, isolated startup component and simulated own-profile reads;
 // this is not a real identity/admission or live-server test.
 async function startupRecoveryComponent(tree, origin){
   const fixtureURL=origin+'/recovery-component';
   for(const [scenario,expected] of [['offline_then_good','Нет связи с сервером'],['503','Нет связи с сервером'],['401','Сетевой вход не подтверждён'],['disabled',null],['good',null]]){
     const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
     let loads=0;
     try{
       await ctx.route('**/*',route=>{
         const url=route.request().url();
         if(url===fixtureURL){
           loads++;
           const state=scenario==='offline_then_good'?(loads===1?'offline':'good'):scenario;
           return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><body>
           <div id="app">Локальная игра</div><div id="balance"><span id="mePoints">—</span><span id="meRep">—</span><span id="meWins">—</span><span id="meInfluence">—</span></div>
           <script>
             if(!localStorage.getItem(${JSON.stringify(pref)}))localStorage.setItem(${JSON.stringify(pref)},'server-owned');
             if(!localStorage.getItem('fixture-local-world'))localStorage.setItem('fixture-local-world','unchanged');
             const state=${JSON.stringify(state)};window.fixtureReads=0;window.fixtureBoot=0;
             window.Game={SocialConfig:{ordinaryDraftConfig:()=>({enabled:state!=='disabled',apiOrigin:location.origin})},
               SocialSession:{getSession:async()=>({sessionId:'fixture-local-session'})},
               SocialApi:{create:()=>({me:async()=>{window.fixtureReads++;if(state==='offline')throw Object.assign(Error('fixture disconnected'),{code:'NETWORK_ERROR',status:0});if(state==='503')throw Object.assign(Error('fixture unavailable'),{status:503});if(state==='401')throw Object.assign(Error('fixture rejected'),{status:401});return {role:'citizen',ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'available'}};}})},
               SocialBattles:{boot:async()=>window.fixtureBoot++},SocialSpectator:{boot:async()=>{}}};
           </script><script src="/AsyncScene/ui/ordinary-gameplay-entry.local.js"></script><script>Game.OrdinaryGameplayEntry.showUnavailable();</script></body>`});
         }
         return new URL(url).origin===origin?route.continue():route.abort();
       });
       const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
       await page.goto(fixtureURL,{waitUntil:'domcontentloaded'});
       const retry=page.getByRole('button',{name:'Повторить подключение'});
       if(expected){
         await page.getByText(expected,{exact:false}).waitFor({state:'visible'});
         assert.equal(await retry.isVisible(),true);assert.equal(await page.locator('#ordinaryNetworkBattleMount').count(),0);
         assert.equal(await page.evaluate(()=>window.fixtureBoot),0);
         if(scenario==='offline_then_good'){
           await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry.click()]);
           await page.locator('#ordinaryNetworkBattleMount').waitFor({state:'attached'});
           assert.equal(await retry.isVisible(),false);assert.equal(await page.locator('#ordinaryNetworkTitle').innerText(),'Сетевой режим');
           assert.equal(await page.evaluate(()=>window.fixtureBoot),1);assert.equal(loads,2);
         }
       }else{
         await page.locator('#ordinaryNetworkUnavailable').waitFor({state:'visible'});
         if(scenario==='good')await page.locator('#ordinaryNetworkBattleMount').waitFor({state:'attached'});
         assert.equal(await retry.isVisible(),false);
       }
       assert.deepEqual(await page.evaluate(k=>[localStorage.getItem(k),localStorage.getItem('fixture-local-world')],pref),['server-owned','unchanged']);
       assert.deepEqual(errors,[]);
     }finally{await ctx.close();}
   }
   console.log(tree+' ORDINARY_STARTUP_RETRY_COMPONENT_BROWSER_PASS');
 }

 // A successful simulated canonical read is followed by a real module-load
 // rejection or session change. Recovery must remain visible after binding.
 async function postBindingRecoveryComponent(tree,origin){
   for(const scenario of ['module_failure','territory_session_changed','public_session_changed','layout_session_changed']){
     const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
     const fixtureURL=origin+'/post-binding-recovery-component';
     let loads=0, moduleRequests=0, layoutRequests=0;
     try{
       await ctx.route('**/*',route=>{
         const url=route.request().url(),pathname=new URL(url).pathname;
         if(url===fixtureURL){
           loads++;
           const first=loads===1;
           const mismatchAt=first?({territory_session_changed:3,public_session_changed:4,layout_session_changed:5}[scenario]||0):0;
           return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><body>
           <div id="app">Локальная игра</div><div id="balance"><span id="mePoints">—</span><span id="meRep">—</span><span id="meWins">—</span><span id="meInfluence">—</span></div>
           <script>
             if(!localStorage.getItem(${JSON.stringify(pref)}))localStorage.setItem(${JSON.stringify(pref)},'server-owned');
             if(!localStorage.getItem('fixture-local-world'))localStorage.setItem('fixture-local-world','unchanged');
             let sessions=0;window.fixtureReads=0;window.fixtureBoot=0;window.fixtureMount=0;
             window.Game={SocialConfig:{ordinaryDraftConfig:()=>({enabled:true,apiOrigin:location.origin,publicChat:true,networkPanels:${scenario==='layout_session_changed'}})},
               SocialSession:{getSession:async()=>({sessionId:++sessions===${mismatchAt}?'other-session':'fixture-local-session'})},
               SocialApi:{create:()=>({me:async()=>{window.fixtureReads++;return {actorId:'fictional-citizen',role:'citizen',ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'available'}};}})},
               SocialBattles:{boot:async()=>window.fixtureBoot++},SocialSpectator:{boot:async()=>{}}};
           </script><script src="/AsyncScene/ui/ordinary-gameplay-entry.local.js"></script><script>Game.OrdinaryGameplayEntry.showUnavailable();</script></body>`});
         }
         if(new URL(url).origin!==origin)return route.abort();
         if(pathname==='/AsyncScene/social/ordinary-public-chat.local.mjs'){
           moduleRequests++;
           if(scenario==='module_failure'&&loads===1)return route.abort('failed');
           return route.fulfill({status:200,contentType:'application/javascript',body:`export function mountOrdinaryPublicChat(target,cfg,id){window.fixtureMount++;const p=document.createElement('p');p.id='fixture-mounted-chat';p.textContent=id;target.append(p);return {};}`});
         }
         if(pathname==='/AsyncScene/social/ordinary-network-panels.local.mjs'){
           layoutRequests++;
           return route.fulfill({status:200,contentType:'application/javascript',body:'export function mountOrdinaryNetworkPanels(){return {};}'});
         }
         return route.continue();
       });
       const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
       await page.goto(fixtureURL,{waitUntil:'domcontentloaded'});
       const retry=page.getByRole('button',{name:'Повторить подключение'});
       const expected=scenario==='module_failure'?'Не удалось завершить подключение. Повтори подключение.':'Сетевой вход изменился. Повтори подключение.';
       await page.getByText(expected,{exact:true}).waitFor({state:'visible',timeout:10000});
       assert.equal(await retry.isVisible(),true);
       assert.equal(await page.locator('#ordinaryNetworkBattleMount').count(),1);
       assert.equal(await page.locator('#fixture-mounted-chat').count(),0);
       assert.deepEqual(await page.evaluate(()=>[window.fixtureReads,window.fixtureBoot,window.fixtureMount]),[1,1,0]);
       assert.equal(await page.evaluate(()=>document.getElementById('app').inert),true);
       assert.equal(moduleRequests,scenario==='territory_session_changed'?0:1);
       assert.equal(layoutRequests,scenario==='layout_session_changed'?1:0);
       await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry.click()]);
       const chat=page.locator('#fixture-mounted-chat');await chat.waitFor({state:'visible',timeout:10000});
       assert.equal(await chat.innerText(),'fixture-local-session');
       assert.equal(await retry.isVisible(),false);
       assert.deepEqual(await page.evaluate(()=>[window.fixtureReads,window.fixtureBoot,window.fixtureMount]),[1,1,1]);
       assert.equal(loads,2);
       assert.deepEqual(await page.evaluate(k=>[localStorage.getItem(k),localStorage.getItem('fixture-local-world')],pref),['server-owned','unchanged']);
       assert.deepEqual(errors,[]);
     }finally{await ctx.close();}
   }
   console.log(tree+' ORDINARY_POST_BINDING_RETRY_COMPONENT_BROWSER_PASS');
 }


 // Real browser DOM, simulated own-profile read and synthetic lifecycle events.
 // This is NOT proof that a browser restored a page from its history cache.
 async function interruptedEntryComponent(tree,origin){
  for(const phase of ['me','spectator']){
   const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
   const url=origin+'/interrupted-entry-component';let loads=0;
   try{
    await ctx.route('**/*',route=>{
     const request=route.request().url();
     if(request===url){
      loads++;const first=loads===1;
      return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><body>
       <div id="app">Локальная игра</div><div id="balance"><span id="mePoints">—</span><span id="meRep">—</span><span id="meWins">—</span><span id="meInfluence">—</span></div>
       <script>
        if(!localStorage.getItem(${JSON.stringify(pref)}))localStorage.setItem(${JSON.stringify(pref)},'server-owned');
        if(!localStorage.getItem('fixture-local-world'))localStorage.setItem('fixture-local-world','unchanged');
        const phase=${JSON.stringify(phase)},first=${first};window.fixtureCounts={me:0,battles:0,spectators:0,disposals:0,latePaints:0};
        let disposed=false,active=null;const held=new Promise(resolve=>{window.fixtureRelease=resolve;});
        window.Game={SocialConfig:{ordinaryDraftConfig:()=>({enabled:true,apiOrigin:location.origin})},
         SocialSession:{getSession:async()=>({sessionId:'fixture-local-session'})},
         SocialApi:{create:()=>({me:async()=>{fixtureCounts.me++;if(first&&phase==='me')await held;return {actorId:'fictional-citizen',role:'citizen',ordinaryProgressMode:'server-owned',ordinaryProgress:{kind:'available'}};}})},
         SocialBattles:{boot:async()=>{fixtureCounts.battles++;const mount=Game.OrdinaryGameplayEntry.networkMount();if(!mount)throw Error("fixture battle mount missing");const marker=document.createElement("p");marker.id="fixtureBattleRendered";marker.textContent="Fictional battle panel";mount.append(marker);}},
         SocialSpectator:{getActive:()=>active,boot:async()=>{fixtureCounts.spectators++;active={dispose(){disposed=true;fixtureCounts.disposals++;}};if(first&&phase==='spectator'){await held;if(!disposed)fixtureCounts.latePaints++;}}}};
       </script><script src="/AsyncScene/ui/ordinary-gameplay-entry.local.js"></script><script>Game.OrdinaryGameplayEntry.showUnavailable();</script></body>`});
     }
     return new URL(request).origin===origin?route.continue():route.abort();
    });
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(phase=>phase==='me'?fixtureCounts.me===1:fixtureCounts.spectators===1,phase);
    // Release the response in the same living document; no navigation or fake BFCache claim.
    await page.evaluate(async()=>{window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));window.fixtureRelease();for(let n=0;n<20;n++)await Promise.resolve();});
    await page.getByText('Подключение было прервано. Повтори подключение.',{exact:true}).waitFor({state:'visible'});
    assert.deepEqual(await page.evaluate(()=>({mount:!!Game.OrdinaryGameplayEntry.networkMount(),accepted:Game.OrdinaryGameplayEntry.acceptsSession('fixture-local-session'),counts:fixtureCounts,inert:document.getElementById('app').inert})),{mount:false,accepted:false,counts:{me:1,battles:phase==='me'?0:1,spectators:phase==='me'?0:1,disposals:phase==='me'?0:1,latePaints:0},inert:true});
    if(phase==='spectator')await page.locator('#ordinaryNetworkBattleMount').waitFor({state:'hidden'});else assert.equal(await page.locator('#ordinaryNetworkBattleMount').count(),0);
    assert.deepEqual(await page.evaluate(k=>[localStorage.getItem(k),localStorage.getItem('fixture-local-world')],pref),['server-owned','unchanged']);
    const retry=page.getByRole('button',{name:'Повторить подключение'});assert.equal(await retry.isVisible(),true);
    // A changed choice must not be converted to an implicit local boot by Retry.
    await page.evaluate(k=>localStorage.removeItem(k),pref);await retry.click();
    await page.getByText('Режим изменился. Выбери локальную игру явно.',{exact:true}).waitFor({state:'visible'});assert.equal(loads,1);
    await page.evaluate(k=>localStorage.setItem(k,'server-owned'),pref);
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),retry.click()]);
    await page.locator('#ordinaryNetworkBattleMount').waitFor({state:'visible'});await page.locator('#ordinaryNetworkBattleMount #fixtureBattleRendered').waitFor({state:'visible'});await page.waitForFunction(()=>fixtureCounts.spectators===1);
    assert.equal(await page.evaluate(()=>Game.OrdinaryGameplayEntry.acceptsSession('fixture-local-session')),true);
    assert.deepEqual(await page.evaluate(()=>fixtureCounts),{me:1,battles:1,spectators:1,disposals:0,latePaints:0});assert.equal(loads,2);
    assert.deepEqual(await page.evaluate(k=>[localStorage.getItem(k),localStorage.getItem('fixture-local-world')],pref),['server-owned','unchanged']);assert.deepEqual(errors,[]);
   }finally{await ctx.close();}
  }
  console.log(tree+' ORDINARY_INTERRUPTED_ENTRY_COMPONENT_BROWSER_PASS');
 }

try{
 for(const tree of ['docs','AsyncScene/Web']){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  // This scenario exercises an existing ordinary profile, not the first lesson.
  // Start with only the fictional nickname; the ordinary owner creates its real save.
  await context.addInitScript(({origin})=>{const key='AsyncScene_direct_default_nickname_v1';if(location.origin===origin&&localStorage.getItem(key)===null)localStorage.setItem(key,'Existing_fixture_local');},{origin});
  try{
   await startupRecoveryComponent(tree,origin);
   await postBindingRecoveryComponent(tree,origin);
   await interruptedEntryComponent(tree,origin);
   const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
   await page.evaluate(()=>Game.UI.stopLoops()); // existing test isolation only
   const local=await readLocal(page);
   const name=await page.evaluate(()=>Game.__S.me.name),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
   assert.equal(await page.evaluate(pref=>localStorage.getItem(pref),pref),null);
   // Save through existing ordinary owner only: no synthetic world data,
   // no direct balance or preference injection.
   assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureConfirmed().kind),'saved');
   const localCheckpoint=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint,key);
   await page.locator('#btnMenu').click();const choice=page.getByRole('button',{name:'Сетевой режим (пока недоступен)'});
   await choice.waitFor({state:'visible',timeout:10000});
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}),choice.click()]);
   const raw=await blocked(page,key);
   const preserved=JSON.parse(raw).checkpoint;
   assert.deepEqual(preserved.state,localCheckpoint.state);assert.deepEqual(preserved.economy,localCheckpoint.economy);assert.equal(preserved.total,localCheckpoint.total);
   await page.reload({waitUntil:'domcontentloaded'});assert.equal(await blocked(page,key),raw);
   console.log(tree+' COLD_ORDINARY_NETWORK_UNAVAILABLE_LOCAL_SAVE_UNTOUCHED PASS');
   // Explicit server-owned preference must still block local play if the early script is absent or obsolete.
   const gateURL=/\/ui\/ordinary-gameplay-entry\.local\.js(?:\?|$)/;
   for(const scenario of ['missing','obsolete']){
     const writes=[];const record=req=>{
       const url=new URL(req.url());
       // The context route already aborts all non-fixture origins. The existing
       // public telemetry attempt is not a gameplay mutation; exclude only its
       // exact POST endpoint, never another /v1 path or origin.
       const blockedTelemetry=req.method()==='POST'&&url.origin==='https://asynchronia-telemetry-private-alpha.raykhalit.workers.dev'&&url.pathname==='/v1/events';
       if(!['GET','HEAD','OPTIONS'].includes(req.method())&&url.pathname.startsWith('/v1/')&&!blockedTelemetry)writes.push(req.url());
     };
     page.on('request',record);
     await page.route(gateURL,route=>route.fulfill(scenario==='missing'?{status:404,contentType:'text/plain',body:'not found'}:{status:200,contentType:'application/javascript',body:'window.__fixtureObsoleteGate=true;'}));
     try{
       await page.reload({waitUntil:'domcontentloaded'});
       const failure=page.locator('#ordinaryNetworkGateFailure');await failure.waitFor({state:'visible'});
       assert.ok((await failure.innerText()).includes('Локальная игра не запущена.'));
       await page.locator('#app').waitFor({state:'hidden'});
       await page.locator('#startScreen').waitFor({state:'hidden'});
       const state=await page.evaluate(({pref,key})=>({pref:localStorage.getItem(pref),raw:localStorage.getItem(key),started:Game.__S?.flags?.started===true||Game.__S?.isStarted===true,capture:Game.OrdinaryWorld.captureStatus(),inert:document.getElementById('app').inert,mode:Game.OrdinaryProgressMode,blocked:Game.OrdinaryGameplayEntry.blocked(),mount:Game.OrdinaryGameplayEntry.networkMount(),obsolete:window.__fixtureObsoleteGate===true,boot:window.__uiBootDiagLines||[]}),{pref,key});
       assert.equal(state.pref,'server-owned');assert.equal(state.raw,raw);assert.equal(state.started,false);assert.equal(state.capture,null);assert.equal(state.inert,true);assert.equal(state.mode,'server-owned');assert.equal(state.blocked,true);assert.equal(state.mount,null);assert.equal(state.obsolete,scenario==='obsolete');assert.ok(state.boot.every(x=>!x.includes('DIRECT_GAME_ENTRY_STARTED')));assert.deepEqual(writes,[]);
     }finally{await page.unroute(gateURL);page.off('request',record);}
     await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),page.getByRole('button',{name:'Повторить загрузку'}).click()]);
     assert.equal(await blocked(page,key),raw);
     assert.equal(await page.locator('#ordinaryNetworkGateFailure').count(),0);
   }
   console.log(tree+' ORDINARY_EARLY_GATE_FAILURE_BROWSER_PASS');
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}),page.getByRole('button',{name:'Вернуться в локальную игру'}).click()]);
   await normal(page);await page.evaluate(()=>Game.UI.stopLoops());
   assert.equal(await page.evaluate(pref=>localStorage.getItem(pref),pref),null);assert.equal(await page.evaluate(()=>Game.__S.me.name),name);
   assert.deepEqual(await readLocal(page),local);
   assert.equal(await page.locator('#ordinaryNetworkUnavailable').count(),0);
   console.log(tree+' RETURN_EXISTING_ORDINARY_LOCAL_WORLD PASS');
  }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await browser.close();}
