"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
function serve(tree){
 const base=path.resolve(root,tree);let apiCalls=0;
 const server=http.createServer((req,res)=>{
  const pathname=new URL(req.url,'http://127.0.0.1').pathname;
  if(pathname.startsWith('/v1/')){apiCalls++;res.writeHead(401,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({error:'UNAUTHORIZED'}));}
  if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();
  const file=path.resolve(base,pathname==='/AsyncScene/'?'index.html':pathname.slice('/AsyncScene/'.length));
  if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
  fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});
 });
 return {server,count:()=>apiCalls};
}
async function normal(page,allowRecovery=false){
 await page.waitForFunction(()=>typeof window.Game?.UI?.renderChatSmart==='function'&&typeof window.Game?.SocialSession?.getSession==='function',null,{timeout:18000});
 const status=()=>page.evaluate(()=>({started:window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true,recovery:!!document.getElementById('ordinaryWorldRecoveryNotice')}));
 let state=await status();
 if(!state.started&&!state.recovery){const b=page.locator('#btnStart');await b.waitFor({state:'visible',timeout:12000});await b.click();}
 await page.waitForFunction(()=>window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true||!!document.getElementById('ordinaryWorldRecoveryNotice'),null,{timeout:15000});
 state=await status();
 if(state.recovery){
  const notice=await page.locator('#ordinaryWorldRecoveryNotice').innerText();
  assert.ok(allowRecovery,'unexpected local recovery: '+notice);
  // The fixture switches the old flag while a local session is marked dirty.
  // The existing recovery owner must ask, not silently reset that save.
  const recover=page.getByRole('button',{name:'Восстановить последнее сохранение',exact:true});
  await recover.waitFor({state:'visible',timeout:5000});
  await recover.click();
  await page.waitForFunction(()=>window.Game?.__S?.flags?.started===true||window.Game?.__S?.isStarted===true,null,{timeout:15000});
 }
 assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
 await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});
 return state.recovery;
}
async function run(browser,tree){
 const {server,count}=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 try{
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  // Save a genuine ordinary world before the old synthetic social session.
  const initial=await page.evaluate(async origin=>{
   Game.UI.stopLoops();
   const capture=Game.OrdinaryWorld.captureConfirmed();
   const key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(Game.__S.me.name);
   const save=localStorage.getItem(key);
   const device=await Game.SocialSession.ensureDeviceKey();
   await Game.SocialSession.setSession('fictional-old-session-001',origin);
   const flag=JSON.stringify({enabled:true,apiOrigin:origin});
   localStorage.setItem(Game.SocialConfig.STORAGE_KEY,flag);
   return {key,save,flag,name:Game.__S.me.name,points:Game.__S.me.points,device:device.publicJwk,capture:capture?.kind};
  },origin);
  assert.equal(initial.capture,'saved');assert.ok(initial.save);
  await page.addInitScript(({key})=>{window.__ordinarySaveAtNavigation=localStorage.getItem(key);},{key:initial.key});
  await page.reload({waitUntil:'domcontentloaded'});
  const escape=page.getByRole('button',{name:'Обычная игра',exact:true});
  await escape.waitFor({state:'visible',timeout:15000});
  assert.ok(count()>0,'old actual API request did not run');
  assert.ok(await page.locator('#socialBattlesRoot .sb-error').count());
  const before=count();
  await escape.click();await page.waitForURL('**/AsyncScene/?play=local&v=safari-local-20261225');
  const saveAtEscape=await page.evaluate(()=>window.__ordinarySaveAtNavigation);
  assert.equal(saveAtEscape,initial.save);
  const recovered=await normal(page,true);
  assert.equal(recovered,true,'dirty checkpoint should require existing recovery choice');
  const restored=await page.evaluate(async ({origin,key})=>{
   Game.UI.stopLoops();
   return {flag:localStorage.getItem(Game.SocialConfig.STORAGE_KEY),
    pref:localStorage.getItem('asynchronia.localPlay.v1'),save:window.__ordinarySaveAtNavigation,
    session:await Game.SocialSession.getSession(origin),device:(await Game.SocialSession.ensureDeviceKey()).publicJwk,
    name:Game.__S.me.name,points:Game.__S.me.points,world:!!localStorage.getItem(key)};
  },{origin,key:initial.key});
  assert.equal(restored.flag,initial.flag);assert.equal(restored.pref,'1');
  assert.equal(restored.name,initial.name);assert.equal(restored.points,initial.points);assert.equal(restored.world,true);
  assert.deepEqual(restored.session,{sessionId:'fictional-old-session-001'});assert.deepEqual(restored.device,initial.device);
  assert.equal(count(),before,'local escape must stop social requests');
  assert.equal(await page.locator('#socialBattlesRoot').count(),0);
  await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  assert.equal(count(),before,'plain URL must retain local mode');
  assert.equal(await page.locator('#socialBattlesRoot').count(),0);
  // Explicitly request deletion on this test device. Cancel must preserve
  // exactly the old login and non-extractable device key.
  await page.goto(origin+'/AsyncScene/?play=local&forgetPilot=1&v=forget-old-login-20261225',{waitUntil:'domcontentloaded'});
  await normal(page);
  const forget=page.getByRole('button',{name:'Забыть старый вход',exact:true});await forget.waitFor({state:'visible'});
  // A newer login between snapshot and deletion must be retained.
  const race=await page.evaluate(async origin=>{
   const old=await Game.SocialSession.returningInvitedSessionSnapshot(origin);
   await Game.SocialSession.setSession('fictional-new-session-002',origin);
   const removed=await Game.SocialSession.forgetLocalInvitedEntry({apiOrigin:origin,snapshot:old,isCurrent:()=>true});
   const current=await Game.SocialSession.getSession(origin);
   await Game.SocialSession.setSession('fictional-old-session-001',origin);
   return {removed,current};
  },origin);
  assert.deepEqual(race,{removed:false,current:{sessionId:'fictional-new-session-002'}});
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);await forget.waitFor({state:'visible'});
  page.once('dialog',dialog=>dialog.dismiss());await forget.click();
  assert.deepEqual(await page.evaluate(origin=>Game.SocialSession.getSession(origin),origin),{sessionId:'fictional-old-session-001'});
  assert.deepEqual((await page.evaluate(()=>Game.SocialSession.ensureDeviceKey())).publicJwk,initial.device);
  page.once('dialog',dialog=>dialog.accept());await forget.click();
  await page.getByText('Старый вход и ключ сайта удалены с этого устройства.',{exact:true}).waitFor({state:'visible'});
  const after=await page.evaluate(async ({origin,key})=>{
   Game.UI.stopLoops();
   let noKey=false;try{await Game.SocialSession.signRequest({method:'GET',path:'/v1/me',sessionId:'fictional-old-session-001',bodyText:''});}catch(e){noKey=e.message==='DEVICE_KEY_MISSING';}
   return {session:await Game.SocialSession.getSession(origin),noKey,
    flag:localStorage.getItem(Game.SocialConfig.STORAGE_KEY),world:!!localStorage.getItem(key),
    name:Game.__S.me.name,points:Game.__S.me.points};
  },{origin,key:initial.key});
  assert.deepEqual(after,{session:null,noKey:true,flag:initial.flag,world:true,name:initial.name,points:initial.points});
  assert.equal(count(),before);
  await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  assert.equal(await page.evaluate(origin=>Game.SocialSession.getSession(origin),origin),null);
  assert.equal(count(),before);
  assert.deepEqual(errors,[]);
  console.log(tree+' FORGET_OLD_LOGIN_PASS');
 }finally{await context.close();await new Promise(resolve=>server.close(resolve));}
}
(async()=>{const engine=process.env.BROWSER_ENGINE==='webkit'?webkit:chromium;const browser=await engine.launch({headless:true,...(engine===chromium&&process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{})});try{for(const tree of ['docs','AsyncScene/Web'])await run(browser,tree)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
