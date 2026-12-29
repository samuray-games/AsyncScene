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
 // The normal DM renderer replaces its rows on a queued render. Never wait
 // for a load event on an obsolete DOM node: observe the current locator.
 const deadline=Date.now()+8000,remaining=()=>Math.max(1,deadline-Date.now());
 let detached=0,scrolled=false,last=null;
 while(Date.now()<deadline){
  try{
   await locator.waitFor({state:'visible',timeout:remaining()});
   if(!scrolled){await locator.scrollIntoViewIfNeeded({timeout:remaining()});scrolled=true;}
   last=await locator.evaluate(img=>{
    const r=img.getBoundingClientRect(),style=getComputedStyle(img);
    return {connected:img.isConnected,complete:img.complete,width:img.naturalWidth,height:img.naturalHeight,
     visible:r.width>0&&r.height>0&&style.visibility!=='hidden'&&style.display!=='none',
     inViewport:r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth};
   },undefined,{timeout:remaining()});
   if(!last.connected){
    if(++detached>3)assert.fail('Sticker image repeatedly detached');
    scrolled=false;continue;
   }
   if(last.complete){
    assert.equal(last.width,512,'wrong or missing original PNG width');
    assert.equal(last.height,512,'wrong or missing original PNG height');
    if(last.visible&&last.inViewport)return;
   }
  }catch(error){
   // Recover only this exact redraw race, never a missing image, failed
   // assertion, hidden panel, or arbitrary timeout.
   if(!/not attached to (?:the )?DOM|element (?:was )?detached/i.test(String(error?.message||error))||++detached>3)throw error;
   scrolled=false;
  }
  await new Promise(resolve=>setTimeout(resolve,40));
 }
 assert.fail('Current sticker image did not become loaded and visible: '+JSON.stringify(last));
}
async function picker(page,channel,title,checkAll=false){
 await page.locator(channel==='chat'?'#ordinaryChatStickerBtn':'#ordinaryDmStickerBtn').tap();
 const dialog=page.locator('#ordinaryStickerDialog');await dialog.waitFor({state:'visible',timeout:10000});
 const cards=dialog.locator('.card');await cards.first().waitFor({state:'visible',timeout:10000});assert.equal(await cards.count(),12);
 if(checkAll){
  const images=dialog.locator('.card img');assert.equal(await images.count(),12);
  for(let i=0;i<12;i++)await fullImage(images.nth(i));
 }
 const card=cards.filter({has:page.locator('.name',{hasText:title})});assert.equal(await card.count(),1);
 await card.getByRole('button',{name:'Отправить: '+title,exact:true}).tap();
 await dialog.waitFor({state:'hidden',timeout:5000});
}
async function runTree(browser,tree){
 const server=serve(tree);await new Promise((res,rej)=>{server.once('error',rej);server.listen(0,'127.0.0.1',res);});const origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
 let releaseInitial,observeInitial,phase="initial",initialRequests=[],failedRequests=[];
 const initialGate=new Promise(resolve=>{releaseInitial=resolve;});
 const initialObserved=new Promise(resolve=>{observeInitial=resolve;});
 try{
  await context.route('**/*',async r=>{
   const url=new URL(r.request().url());if(url.origin!==origin)return r.abort();
   if(url.pathname.endsWith('/ui/ordinary-sticker-picker.mjs')){
    if(phase==="initial"){initialRequests.push(url.href);if(initialRequests.length===1){observeInitial();await initialGate;}}
    else if(phase==="failed"){failedRequests.push(url.href);if(failedRequests.length===1)return r.abort("failed");}
   }
   return r.continue();
  });
  const page=await context.newPage();await page.goto(origin+'/AsyncScene/',{waitUntil:'domcontentloaded'});await normal(page);
  // The real eligible ordinary control is visible while its module is delayed.
  const chatSticker=page.locator('#ordinaryChatStickerBtn');
  await page.waitForFunction(()=>document.getElementById('ordinaryChatStickerBtn').title==='Загрузка стикеров…');
  assert.ok(await chatSticker.isVisible());
  await Promise.race([initialObserved,new Promise((_,reject)=>setTimeout(()=>reject(Error("Initial catalogue request not observed")),5000))]);assert.equal(initialRequests.length,1);
  releaseInitial();
  await page.waitForFunction(()=>document.getElementById('ordinaryChatStickerBtn').title==='Стикеры');
  assert.equal(initialRequests.length,1);
  const name=await page.evaluate(()=>Game.__S.me.name),key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
  // Save an actual pre-sticker-format checkpoint and exercise normal reload.
  assert.equal(await page.evaluate(()=>Game.OrdinaryWorld.captureConfirmed().kind),'saved');
  assert.equal(await page.evaluate(key=>Object.hasOwn(JSON.parse(localStorage.getItem(key)).checkpoint.state,'ordinaryDmHistory'),key),false);
  // Reload the same real local profile. Abort exactly the first catalogue
  // request; its rejected module URL cannot silently hide the control.
  phase="failed";await page.reload({waitUntil:'domcontentloaded'});await normal(page);assert.equal(await page.evaluate(()=>Game.__S.me.name),name);
  await page.waitForFunction(()=>document.getElementById('ordinaryChatStickerBtn').title==='Стикеры пока недоступны');
  assert.ok(await chatSticker.isVisible());assert.equal(failedRequests.length,1);
  assert.equal(new URL(failedRequests[0]).searchParams.get('retry'),null);
  const before=await stats(page),chatBefore=await page.evaluate(()=>({rows:Game.__S.chat,previousPlayerMessageAt:Game.__S.lastPlayerMessageAt??null,nonces:Game.__S.chatAutoReplyNonceByMessageId||{}})),chatCount=chatBefore.rows.length;
  // A sticker is a typed message, and must not submit the ordinary text draft.
  await page.locator('#chatInput').fill('отдельный неотправленный текст');
  await picker(page,'chat','О, свои!',true);
  assert.equal(failedRequests.length,2,'only one explicit catalogue retry');
  assert.equal(new URL(failedRequests[0]).searchParams.get('v'),'ordinary_stickers_catalogue_20261225');
  assert.equal(new URL(failedRequests[1]).searchParams.get('v'),'ordinary_stickers_catalogue_20261225');
  assert.equal(new URL(failedRequests[1]).searchParams.get('retry'),'1');
  phase="normal";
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
  // Manually named ordinary local play remains usable without a generated
  // nickname binding. Exercise both missing and different keys in this
  // disposable active profile; no actual save key or checkpoint can change.
  await page.locator('#mobileTabDm').tap();
  await page.locator('#ordinaryChatStickerBtn').waitFor({state:'visible'});
  const nickKey='AsyncScene_direct_default_nickname_v1';
  for(const [other,chatTitle,chatId,dmTitle,dmId] of [[null,'О, свои!','046-0001','АХАХА!','046-0002'],['Fictional older save','О, свои!','046-0001','АХАХА!','046-0002']]){
   await page.evaluate(({key,other})=>{if(other===null)localStorage.removeItem(key);else localStorage.setItem(key,other);Game.UI.renderAll();},{key:nickKey,other});
   assert.equal(await page.evaluate(()=>Game.SocialConfig.read().reason),'FLAG_OFF');
   assert.equal(await page.evaluate(()=>Game.OrdinaryHistory.forState(Game.__S)),null);
   assert.equal(await page.evaluate(()=>Game.OrdinaryStickers.eligible()),true);
   const before=await stats(page);
   const prior=await page.evaluate(peer=>{const S=Game.__S;return {chat:S.chat,dm:S.dm.logs[peer],name:S.me.name,at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},worldKeys:Object.keys(localStorage).filter(k=>k.startsWith('AsyncScene_ordinary_world_v1:')).sort().map(k=>[k,localStorage.getItem(k)]),nick:localStorage.getItem('AsyncScene_direct_default_nickname_v1')};},peer);
   assert.equal(prior.nick,other);
   const chatButton=page.locator('#ordinaryChatStickerBtn');assert.equal(await chatButton.getAttribute('title'),'Стикеры · сохранение не подтверждено');
   await chatButton.tap();
   const temporary=page.locator('#ordinaryStickerDialog');await temporary.waitFor({state:'visible'});
   assert.equal(await temporary.locator(':scope > p[role="status"]').innerText(),'Стикеры появятся в текущей игре. Сохранение после перезагрузки не подтверждено.');
   const card=temporary.locator('.card').filter({has:page.locator('.name',{hasText:chatTitle})});await card.waitFor({state:'visible'});await card.getByRole('button',{name:'Отправить: '+chatTitle,exact:true}).tap();
   await temporary.waitFor({state:'hidden'});
   await fullImage(page.locator('#chatLog img[data-sticker-id="'+chatId+'"]').last());
   await page.evaluate(peer=>Game.UI.openDM(peer),peer);
   await page.locator('#ordinaryDmStickerBtn').waitFor({state:'visible'});
   await picker(page,'dm',dmTitle);
   await fullImage(page.locator('#dmLog img[data-sticker-id="'+dmId+'"]').last());
   const after=await page.evaluate(peer=>{const S=Game.__S;return {chat:S.chat,dm:S.dm.logs[peer],name:S.me.name,at:S.lastPlayerMessageAt??null,nonces:S.chatAutoReplyNonceByMessageId||{},worldKeys:Object.keys(localStorage).filter(k=>k.startsWith('AsyncScene_ordinary_world_v1:')).sort().map(k=>[k,localStorage.getItem(k)]),nick:localStorage.getItem('AsyncScene_direct_default_nickname_v1')};},peer);
   assert.equal(after.name,name);assert.equal(after.nick,other);
   assert.deepEqual(after.worldKeys,prior.worldKeys);assert.deepEqual(after.chat.slice(0,-1),prior.chat);assert.deepEqual(after.dm.slice(0,-1),prior.dm);
   assert.equal(after.chat.at(-1).stickerId,chatId);assert.equal(after.chat.at(-1).sourceTag,'ordinary_sticker');assert.equal(after.chat.at(-1).text,'');
   assert.equal(after.dm.at(-1).stickerId,dmId);assert.equal(after.dm.at(-1).text,'');assert.equal(after.dm.at(-1).from,name);
   assert.equal(after.at,prior.at);assert.deepEqual(after.nonces,prior.nonces);assert.deepEqual(await stats(page),before);
   await page.locator('#mobileTabDm').tap();await page.locator('#ordinaryChatStickerBtn').waitFor({state:'visible'});
  }
  // Keep the fictional binding unavailable until this disposable context closes.
  // Restoring the fixture key here would let normal pagehide save temporary rows.
  console.log(tree+' ORDINARY_STICKER_MANUAL_NAME_PASS');
  console.log(tree+' ORDINARY_STICKER_RETRY_PASS');
  console.log(tree+' ORDINARY_LOCAL_STICKERS_PASS');
 }finally{releaseInitial();await context.close();await new Promise(r=>server.close(r));}
}
(async()=>{const browser=process.env.BROWSER_ENGINE==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{for(const tree of ['docs','AsyncScene/Web'])await runTree(browser,tree);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
