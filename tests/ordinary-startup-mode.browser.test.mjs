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
try{
 for(const tree of ['docs','AsyncScene/Web']){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  try{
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
   await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded',timeout:15000}),page.getByRole('button',{name:'Вернуться в локальную игру'}).click()]);
   await normal(page);await page.evaluate(()=>Game.UI.stopLoops());
   assert.equal(await page.evaluate(pref=>localStorage.getItem(pref),pref),null);assert.equal(await page.evaluate(()=>Game.__S.me.name),name);
   assert.deepEqual(await readLocal(page),local);
   assert.equal(await page.locator('#ordinaryNetworkUnavailable').count(),0);
   console.log(tree+' RETURN_EXISTING_ORDINARY_LOCAL_WORLD PASS');
  }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await browser.close();}
