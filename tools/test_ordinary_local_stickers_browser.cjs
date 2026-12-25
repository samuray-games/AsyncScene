"use strict";
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=process.env.POLEMIA_REPO||path.resolve(__dirname,'..');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp'};
function serve(tree){const base=path.resolve(root,tree);return http.createServer((req,res)=>{let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}catch(_){return res.writeHead(400).end();}if(pathname==='/AsyncScene/')pathname='/AsyncScene/index.html';if(!pathname.startsWith('/AsyncScene/'))return res.writeHead(404).end();const file=path.resolve(base,pathname.slice('/AsyncScene/'.length));if(!file.startsWith(base+path.sep))return res.writeHead(404).end();fs.readFile(file,(err,bytes)=>{if(err)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);});});}
async function normal(page){
 await page.waitForFunction(()=>typeof Game?.UI?.renderChatSmart==='function'&&typeof Game?.UI?.selectMobilePanel==='function'&&typeof Game?.OrdinaryStickers?.refresh==='function',null,{timeout:15000});
 if(!await page.evaluate(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true)){
  const start=page.locator('#btnStart');await start.waitFor({state:'visible',timeout:12000});await start.click();
 }
 await page.waitForFunction(()=>Game.__S?.flags?.started===true||Game.__S?.isStarted===true,null,{timeout:15000});
 assert.equal(await page.evaluate(()=>Game.__S.flags?.stage715Demo===true),false);
 assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
 await page.locator('#chatLog').waitFor({state:'visible',timeout:12000});
 await page.evaluate(()=>Game.UI.stopLoops?.());
 await page.locator('#ordinaryChatStickerBtn').waitFor({state:'visible',timeout:12000});
}
const stats=page=>page.evaluate(()=>{const s=Game.__S;return {points:s.me.points,rep:s.rep,wins:s.me.wins,influence:s.me.influence,battles:s.battles.length,events:s.events.length,reward:s.points.lastChatRewardAt||0,total:Game._ConflictEconomy.sumPointsSnapshot().total,ledger:JSON.stringify(Game.__D.moneyLog)};});
async function fullImage(locator){
 await locator.waitFor({state:'visible',timeout:8000});
 await locator.scrollIntoViewIfNeeded();
 await locator.evaluate(img=>new Promise((resolve,reject)=>{
  if(img.complete){if(img.naturalWidth===512&&img.naturalHeight===512)resolve();else reject(Error('wrong or missing original PNG'));return;}
  img.addEventListener('load',()=>img.naturalWidth===512&&img.naturalHeight===512?resolve():reject(Error('wrong PNG dimensions')),{once:true});
  img.addEventListener('error',()=>reject(Error('original PNG unavailable')),{once:true});
 }));
 assert.equal(await locator.evaluate(img=>img.naturalWidth),512);
 assert.equal(await locator.evaluate(img=>img.naturalHeight),512);
}
async function picker(page,channel,title,checkAll=false){
 await page.locator(channel==='chat'?'#ordinaryChatStickerBtn':'#ordinaryDmStickerBtn').tap();
 const dialog=page.locator('#ordinaryStickerDialog');await dialog.waitFor({state:'visible',timeout:10000});
 const cards=dialog.locator('.card');assert.equal(await cards.count(),12);
 if(checkAll){
  const images=dialog.locator('.card img');assert.equal(await images.count(),12);
  for(let i=0;i<12;i++)await fullImage(images.nth(i));
 }
 const card=cards.filter({has:page.locator('.name',{hasText:title})});assert.equal(await card.count(),1);
 await card.getByRole('button',{name:'Отправить',exact:true}).tap();
 await dialog.waitFor({state:'hidden',timeout:5000});
}
async function runTree(browser,tree){
 const server=serve(tree);await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',res);});const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 try{
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  const name=await page.evaluate(()=>Game.__S.me.name),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
  // Save an actual pre-sticker-format checkpoint and exercise normal reload.
  assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureConfirmed().kind),'saved');
  assert.equal(await page.evaluate(key=>Object.hasOwn(JSON.parse(localStorage.getItem(key)).checkpoint.state,'ordinaryDmHistory'),key),false);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);assert.equal(await page.evaluate(()=>Game.__S.me.name),name);
  const before=await stats(page),chatBefore=await page.evaluate(()=>({rows:Game.__S.chat,previousPlayerMessageAt:Game.__S.lastPlayerMessageAt??null,nonces:Game.__S.chatAutoReplyNonceByMessageId||{}})),chatCount=chatBefore.rows.length;
  // A sticker is a typed message, and must not submit the ordinary text draft.
  await page.locator('#chatInput').fill('отдельный неотправленный текст');
  await picker(page,'chat','О, свои!',true);
  assert.equal(await page.locator('#chatInput').inputValue(),'отдельный неотправленный текст');
  const publicRow=await page.evaluate(()=>{const rows=Game.__S.chat.filter(row=>row.stickerId==='046-0001');return {count:rows.length,row:rows[0],total:Game.__S.chat.length,previousRows:Game.__S.chat.slice(0,-1),previousPlayerMessageAt:Game.__S.lastPlayerMessageAt??null,nonces:Game.__S.chatAutoReplyNonceByMessageId||{}};});
  assert.equal(publicRow.count,1);assert.equal(publicRow.total,chatCount+1);
  assert.deepEqual(publicRow.previousRows,chatBefore.rows);
  assert.equal(publicRow.previousPlayerMessageAt,chatBefore.previousPlayerMessageAt);
  assert.deepEqual(publicRow.nonces,chatBefore.nonces);
  assert.equal(publicRow.row.text,'');assert.equal(publicRow.row.speakerId,'me');assert.equal(publicRow.row.sourceTag,'ordinary_sticker');
  assert.deepEqual(await stats(page),before);
  await fullImage(page.locator('#chatLog img[data-sticker-id="046-0001"]'));
  const peer=await page.evaluate(()=>Object.values(Game.__S.players).find(row=>row.npc===true&&row.role==='crowd')?.id);assert.ok(peer);
  // Existing ordinary DM entry, actual composer and ordinary text path.
  await page.evaluate(id=>Game.UI.openDM(id),peer);
  await page.locator('#dmInput').waitFor({state:'visible',timeout:10000});
  await page.locator('#dmInput').fill('обычная реплика');
  await page.locator('#dmSend').tap();
  await page.waitForFunction(id=>(Game.__S.dm.logs[id]||[]).some(row=>row.from===Game.__S.me.name&&row.text==='обычная реплика'),peer);
  const dmBefore=await stats(page),priorDm=await page.evaluate(id=>Game.__S.dm.logs[id],peer);
  await page.locator('#dmInput').fill('ещё один неотправленный текст');
  await picker(page,'dm','АХАХА!');
  assert.equal(await page.locator('#dmInput').inputValue(),'ещё один неотправленный текст');
  const thread=await page.evaluate(id=>Game.__S.dm.logs[id],peer);
  assert.equal(thread.length,priorDm.length+1);
  assert.deepEqual(thread.slice(0,-1),priorDm);assert.equal(thread.at(-1).stickerId,'046-0002');assert.equal(thread.at(-1).text,'');
  assert.deepEqual(await stats(page),dmBefore);
  await fullImage(page.locator('#dmLog img[data-sticker-id="046-0002"]'));
  // No manual capture here: actual sticker send already committed the settled
  // checkpoint. Real page reload runs the ordinary existing pagehide/boot.
  assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureStatus().kind),'saved');
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).checkpoint.state,key);
  assert.deepEqual(saved.ordinaryDmHistory,{[peer]:thread});
  assert.deepEqual(saved.chat.find(row=>row.id===publicRow.row.id),publicRow.row);
  await page.reload({waitUntil:'domcontentloaded'});await normal(page);
  assert.deepEqual(await stats(page),dmBefore);
  assert.equal(await page.locator('#chatLog img[data-sticker-id="046-0001"]').count(),1);
  await fullImage(page.locator('#chatLog img[data-sticker-id="046-0001"]'));
  assert.deepEqual(await page.evaluate(id=>Game.__S.dm.logs[id],peer),thread);
  await page.evaluate(id=>Game.UI.openDM(id),peer);
  await fullImage(page.locator('#dmLog img[data-sticker-id="046-0002"]'));
  assert.equal(await page.locator('#dmLog img[data-sticker-id="046-0002"]').count(),1);
  assert.ok((await page.locator('#dmLog').innerText()).includes('обычная реплика'));
  assert.deepEqual(await stats(page),dmBefore);
  console.log(tree+' ORDINARY_LOCAL_STICKERS_PASS');
 }finally{await context.close();await new Promise(r=>server.close(r));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
