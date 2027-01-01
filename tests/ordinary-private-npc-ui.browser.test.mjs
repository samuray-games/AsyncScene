// Real DOM component proof with synthetic owner-mailbox replies. The signed
// server response is separately covered in ordinary-private-chat-draft.local.test.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {chromium,webkit} from 'playwright';

const root=process.env.POLEMIA_REPO||fileURLToPath(new URL('../',import.meta.url));
const npcText='ЛИЧНАЯ NPC ФИКСТУРА';
const reply={messageId:'11111111-1111-4111-8111-111111111111',kind:'npc-private-reaction',npcId:'npc_rin',npcDisplayName:'Рин',text:npcText,createdAtServer:'2026-12-27T00:00:00.000Z'};
const human={messageId:'human-1',channel:'private',kind:'text',state:'active',authorActorId:'ordinary-network-A',recipientActorId:'ordinary-network-C',authorDisplayName:'Альфа',recipientDisplayName:'Чарли',content:{text:'Человеческая личка'},revision:1};
function serve(tree){
 const base=path.resolve(root,tree);
 return createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/'){
   const late=url.searchParams.get('case')==='late',scroll=url.searchParams.get('case')==='npc-scroll',familiar=url.searchParams.get('case')==='npc-familiar',npcSwitch=url.searchParams.get('case')==='npc-sticker-switch',historical=url.searchParams.get('historical')==='1',sticker=scroll||familiar||npcSwitch||url.searchParams.get('case')==='npc-sticker';
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   return res.end(`<!doctype html><meta charset="utf-8"><body><div id="mount"><section id="public"><div id="preview" hidden></div></section></div>
   <script type="module">
   import {mountOrdinaryPrivateChat} from "/social/ordinary-private-chat.local.mjs";
   const root=document.getElementById("mount"),publicPanel=document.getElementById("public"),preview=document.getElementById("preview");
   let active="A",releaseLate=null,releaseStickerAck=null,rejectStickerAck=null,withdrawn=false,stickerCapability=false;const queues={A:[],B:[]};
   const row=${JSON.stringify(reply)},human=${JSON.stringify(human)};
   const full={messages:[human],nextAfter:1,hasMore:false,npcReplies:[row]};
   const stickerEnabled=${JSON.stringify(sticker)},scrollEnabled=${JSON.stringify(scroll)},familiarEnabled=${JSON.stringify(familiar)},historical=${JSON.stringify(historical)},npcSwitch=${JSON.stringify(npcSwitch)};
   const rid=n=>"a2000000-0000-4000-8000-"+String(n).padStart(12,"0");
   const rx=(n,npcId="npc_rin",npcDisplayName="Рин")=>({messageId:rid(n),kind:"npc-private-reaction",npcId,npcDisplayName,text:"Scroll fixture "+n,createdAtServer:new Date(Date.UTC(2026,11,27,0,n)).toISOString()});
   const scrollRows=Array.from({length:14},(_,i)=>rx(14-i));let scrollReplies=scrollRows,scrollStickers=[];
   const knownRin={npcId:"npc_rin",npcDisplayName:"Рин"},knownWeak={npcId:"npc_weak",npcDisplayName:"Слабак"};
   const fifty=Array.from({length:50},(_,i)=>rx(149-i,"npc_weak","Слабак"));
   let familiarRows=historical?fifty:[row],familiarContacts=historical?[knownRin,knownWeak]:[knownRin];
   if(npcSwitch)localStorage.removeItem("fixture-npc-stickers");
   const stored=()=>JSON.parse(localStorage.getItem("fixture-npc-stickers")||"[]");
   const empty={messages:[],nextAfter:0,hasMore:false};
   const state=window.fixture={reads:{A:0,B:0},sends:0,stickerAckReady:false,stickerOperationIds:[],stickerTargets:[],rejectStickerAck:()=>rejectStickerAck?.(),lateReady:false,lateDelivered:false,enqueue:(id,value)=>queues[id].push(value),withdraw:()=>{withdrawn=true;},enableStickers:()=>{stickerCapability=true;}};
   if(scrollEnabled){state.scrollStep=step=>{
    if(step===1)scrollReplies=[rx(15,"npc_weak","Слабак"),...scrollRows];
    if(step===2)scrollStickers=[{messageId:rid(16),kind:"npc-private-sticker",npcId:"npc_weak",npcDisplayName:"Слабак",content:{stickerId:"046-0001"},createdAtServer:"2026-12-27T00:16:00.000Z"}];
    if(step===3)scrollReplies=[rx(17),...scrollReplies];
   };}
   if(familiarEnabled)state.familiarStep=step=>{
    if(step===1){familiarRows=fifty;familiarContacts=[knownRin,knownWeak];}
    if(step===2)familiarContacts=[{npcId:"npc_rin",npcDisplayName:"Неверное имя"},knownWeak];
    if(step===3)familiarContacts=[knownRin,knownWeak];
    if(step===4)familiarContacts=undefined;
    if(step===5)familiarContacts=[];
    if(step===6)familiarContacts={malformed:true};
   };
   const apiFor=sessionId=>({
    listOrdinaryPrivateMessages(after){
     state.reads[sessionId]++;
     if(familiarEnabled&&sessionId==="A")return Promise.resolve({messages:after?[]:[human],nextAfter:1,hasMore:false,npcReplies:familiarRows,npcStickers:[],...(familiarContacts===undefined?{}:{npcContacts:familiarContacts})});
     if(scrollEnabled&&sessionId==="A")return Promise.resolve({messages:after?[]:[human],nextAfter:1,hasMore:false,npcReplies:scrollReplies,npcStickers:scrollStickers});
     if(sessionId==="A"&&${JSON.stringify(late)}&&!state.lateReady){state.lateReady=true;return new Promise(resolve=>{releaseLate=()=>{state.lateDelivered=true;resolve(full);};});}
     return Promise.resolve(queues[sessionId].shift()||(sessionId==="A"&&!withdrawn?{...full,messages:after?[]:[human],nextAfter:Math.max(1,after),...(stickerEnabled&&stickerCapability?{npcStickers:stored()}:{}),...(npcSwitch?{npcContacts:[knownRin,knownWeak]}:{})}:{...empty,nextAfter:after}));
    },
    listBattles:async()=>({battles:[]}),dispose(){},sendOrdinaryPrivateMessage(){state.sends++;throw Error("unexpected write");},
    sendOrdinaryNpcPrivateSticker(clientOperationId,npcId,stickerId){
     state.stickerTargets.push(npcId);state.stickerOperationIds.push(clientOperationId);
     if(!stickerEnabled||npcId!=="npc_rin"||stickerId!=="046-0001")throw Error("unexpected sticker");
     state.sends++;
     const message={messageId:"22222222-2222-4222-8222-222222222222",kind:"npc-private-sticker",npcId,npcDisplayName:"Рин",content:{stickerId},createdAtServer:"2026-12-27T00:01:00.000Z"};
     state.stickerAckReady=true;
     return new Promise((resolve,reject)=>{releaseStickerAck=()=>{localStorage.setItem("fixture-npc-stickers",JSON.stringify([message]));resolve({ok:true,clientOperationId,message});};rejectStickerAck=()=>reject(new Error("fixture sticker rejection"));});
    }
   });
   window.Game={NPC:{PLAYERS:[{id:"npc_rin",name:"Рин",role:"crowd"},...((scrollEnabled||familiarEnabled||npcSwitch)?[{id:"npc_weak",name:"Слабак",role:"crowd"}]:[])]},OrdinaryTrophies:scrollEnabled?{fromNetworkView(){},renderNetworkCard(){}}:undefined,OrdinaryGameplayEntry:{networkMount:()=>root,acceptsSession:id=>id===active},
   SocialConfig:{ordinaryDraftConfig:()=>({privateChat:true})},SocialSession:{SESSION_EVENT:"fixture-session-change"},SocialApi:{create:({sessionId})=>apiFor(sessionId)}};
   const mount=id=>mountOrdinaryPrivateChat(root,{apiOrigin:location.origin,revisionChat:false,npcPrivateStickers:stickerEnabled},id,"ordinary-network-"+id,{panel:publicPanel,privatePreview:preview});
   mount("A");
   state.switchToB=()=>{active="B";window.dispatchEvent(new Event("fixture-session-change"));mount("B");};
   state.releaseLate=()=>releaseLate?.();
   state.releaseStickerAck=()=>releaseStickerAck?.();
   document.body.dataset.fixtureReady="true";
   </script></body>`);
  }
  let decoded;try{decoded=decodeURIComponent(url.pathname);}catch{return res.writeHead(400).end();}
  const file=path.resolve(base,'.'+decoded);
  if(!file.startsWith(base+path.sep))return res.writeHead(404).end();
  try{res.writeHead(200,{'Content-Type':file.endsWith('.png')?'image/png':'text/javascript; charset=utf-8','Cache-Control':'no-store'});res.end(readFileSync(file));}
  catch{if(!res.headersSent)res.writeHead(404);res.end();}
 });
}
const engine=process.env.BROWSER_ENGINE==='webkit'?'webkit':'chromium';
const binary=process.env.CHROMIUM;
if(engine==='chromium')assert.ok(binary);
const browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch({executablePath:binary,headless:true});
try{
 for(const tree of ['docs','AsyncScene/Web']){
  const server=serve(tree);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+server.address().port;
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  try{
   await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   const contact=()=>page.getByRole('button',{name:'Рин · NPC',exact:true});
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});
   await contact().click();const log=page.locator('#ordinaryNetworkPrivateChatLog');
   assert.equal(await log.getByText(npcText,{exact:true}).count(),1);
   assert.equal(await page.locator('#ordinaryNetworkPrivateChat form').isVisible(),false);
   assert.equal(await page.locator('#public').getByText(npcText,{exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:'Стикеры',exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.fixture.sends),0);
   await page.getByRole('button',{name:'Чарли',exact:true}).click();
   assert.equal(await log.getByText(human.content.text,{exact:true}).count(),1);
   assert.equal(await page.locator('#ordinaryNetworkPrivateChat form').isVisible(),true);
   await page.reload({waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   assert.equal(await log.getByText(npcText,{exact:true}).count(),1);
   // A validated page withdraws the sidecar; a following malformed page must
   // not leave stale content from the earlier visible selection.
   await page.evaluate(()=>{window.fixture.withdraw();window.fixture.enqueue("A",{messages:[],nextAfter:2,hasMore:true});window.fixture.enqueue("A",{messages:null,nextAfter:2,hasMore:false});window.fixture.enqueue("A",{messages:[],nextAfter:2,hasMore:false});});
   await page.getByText('История лички пока недоступна.',{exact:true}).waitFor({state:'visible'});
   assert.equal(await contact().count(),0);assert.equal(await log.getByText(npcText,{exact:true}).count(),0);
   await page.getByText('История лички пока недоступна.',{exact:true}).waitFor({state:'hidden'});
   assert.equal(await contact().count(),0);assert.equal(await log.getByText(npcText,{exact:true}).count(),0);
   await page.goto(origin+'/?case=late',{waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>window.fixture.lateReady);
   await page.evaluate(()=>window.fixture.switchToB());
   await page.waitForFunction(()=>window.fixture.reads.B>0);
   await page.evaluate(()=>window.fixture.releaseLate());
   await page.waitForFunction(()=>window.fixture.lateDelivered);
   assert.equal(await contact().count(),0);
   assert.equal(await page.getByText(npcText,{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.fixture.sends),0);
   await page.goto(origin+'/?case=npc-sticker',{waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   assert.equal(await log.getByText(npcText,{exact:true}).count(),1);
   assert.equal(await page.locator('#ordinaryNetworkPrivateChat form').isVisible(),false);
   assert.equal(await page.getByRole('button',{name:'Стикеры',exact:true}).count(),0);
   await page.evaluate(()=>window.fixture.enableStickers());
   await page.getByRole('button',{name:'Стикеры',exact:true}).waitFor({state:'visible'});
   await page.getByRole('button',{name:'Стикеры',exact:true}).click();
   const stickerPicker=page.locator('.ordinary-network-sticker-picker');
   const cards=stickerPicker.locator('article.card');
   await cards.first().waitFor({state:'visible'});
   const titles=await cards.locator('.name').allTextContents();
   assert.equal(titles.length,12);assert.equal(new Set(titles).size,12);
   for(const title of titles){
    const card=cards.filter({has:page.getByText(title,{exact:true})});
    assert.equal(await card.getByRole('button',{name:'Отправить: '+title,exact:true}).count(),1);
    const fav=card.getByRole('button',{name:'В избранное: '+title,exact:true});
    assert.equal(await fav.count(),1);assert.equal(await fav.getAttribute('aria-pressed'),'false');
   }
   const firstSticker=cards.filter({has:page.getByText('О, свои!',{exact:true})});
   await firstSticker.getByRole('button',{name:'В избранное: О, свои!',exact:true}).click();
   assert.equal(await firstSticker.getByRole('button',{name:'Убрать из избранного: О, свои!',exact:true}).getAttribute('aria-pressed'),'true');
   await firstSticker.getByRole('button',{name:'Убрать из избранного: О, свои!',exact:true}).click();
   assert.equal(await firstSticker.getByRole('button',{name:'В избранное: О, свои!',exact:true}).getAttribute('aria-pressed'),'false');
   console.log(tree+' ORDINARY_STICKER_CONTROL_ACCESSIBLE_NAMES_BROWSER_PASS');
   await firstSticker.getByRole('button',{name:'Отправить: О, свои!',exact:true}).click();
   const ownSticker=log.locator('[data-npc-sticker-id="22222222-2222-4222-8222-222222222222"]');
   await page.waitForFunction(()=>window.fixture.stickerAckReady);
   assert.equal(await ownSticker.count(),0);
   await page.evaluate(()=>window.fixture.releaseStickerAck());
   await ownSticker.waitFor({state:'visible'});
   assert.equal(await ownSticker.count(),1);
   await ownSticker.locator('img').evaluate(img=>img.decode());
   assert.equal(await page.evaluate(()=>window.fixture.sends),1);
   assert.equal(await page.locator('#preview img').count(),0);
   await page.reload({waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   await page.evaluate(()=>window.fixture.enableStickers());
   await ownSticker.waitFor({state:'visible'});assert.equal(await ownSticker.count(),1);
   assert.equal(await log.getByText(npcText,{exact:true}).count(),1);
   await page.getByRole('button',{name:'Чарли',exact:true}).click();
   assert.equal(await ownSticker.count(),0);
   assert.equal(await log.getByText(human.content.text,{exact:true}).count(),1);
   assert.deepEqual(errors,[]);
   console.log(tree+' ORDINARY_NPC_STICKER_COMPONENT_BROWSER_PASS');
   await page.goto(origin+'/?case=npc-sticker-switch',{waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   await page.evaluate(()=>window.fixture.enableStickers());await page.getByRole('button',{name:'Стикеры',exact:true}).waitFor({state:'visible'});await page.getByRole('button',{name:'Стикеры',exact:true}).click();
   const switchPicker=page.locator('.ordinary-network-sticker-picker'),switchSend=switchPicker.getByRole('button',{name:'Отправить: О, свои!',exact:true}),switchStatus=page.locator('#ordinaryNetworkPrivateChat > p[role="status"]'),weakSwitch=page.getByRole('button',{name:'Слабак · NPC',exact:true});
   await switchSend.press('Enter');await page.waitForFunction(()=>window.fixture.stickerOperationIds.length===1);await page.evaluate(()=>window.fixture.rejectStickerAck());
   await page.waitForFunction(()=>document.querySelector('#ordinaryNetworkPrivateChat > p[role="status"]')?.textContent==='Не удалось подтвердить стикер.');
   assert.equal(await switchStatus.textContent(),'Не удалось подтвердить стикер.','same-target error text remains unchanged');
   await page.waitForFunction(()=>{const button=document.querySelector('#ordinaryNetworkPrivateChat .ordinary-network-sticker-picker')?.shadowRoot?.querySelector('button[aria-label="Отправить: О, свои!"]');return !!button&&!button.disabled;});
   await switchSend.press('Enter');await page.waitForFunction(()=>window.fixture.stickerOperationIds.length===2);
   await weakSwitch.click();assert.equal(await weakSwitch.getAttribute('aria-pressed'),'true');assert.equal(await switchPicker.isVisible(),false);
   await weakSwitch.focus();assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('[data-npc-contact="npc_weak"]')),true,'establish B focus before rejection');
   await page.evaluate(()=>window.fixture.rejectStickerAck());
   await page.waitForFunction(()=>document.querySelector('#ordinaryNetworkPrivateChat > p[role="status"]')?.textContent==='Не удалось подтвердить стикер для Рин.');
   assert.equal(await switchStatus.textContent(),'Не удалось подтвердить стикер для Рин.');
   assert.equal(await weakSwitch.getAttribute('aria-pressed'),'true');assert.equal(await switchPicker.isVisible(),false);
   assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('[data-npc-contact="npc_weak"]')),true,'late failure must not steal focus from B');
   assert.deepEqual(await page.evaluate(()=>window.fixture.stickerTargets),['npc_rin','npc_rin']);
   const operationIds=await page.evaluate(()=>window.fixture.stickerOperationIds);assert.equal(operationIds[0],operationIds[1],'retry keeps the same client operation ID');
   assert.equal(await page.evaluate(()=>window.fixture.sends),2);assert.deepEqual(errors,[]);
   console.log(tree+' ORDINARY_NPC_LATE_STICKER_STATUS_BROWSER_PASS');
   console.log(tree+' ORDINARY_PRIVATE_NPC_CONTACT_COMPONENT_BROWSER_PASS');
   await page.goto(origin+'/?case=npc-scroll',{waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   const weak=page.getByRole('button',{name:'Слабак · NPC',exact:true});
   await page.evaluate(()=>{const log=document.getElementById('ordinaryNetworkPrivateChatLog');if(log.scrollHeight<=log.clientHeight+20)throw Error('scroll fixture is not overflowing');log.scrollTop=17;window.fixture.priorRows=Array.from(log.children);window.fixture.priorScroll=log.scrollTop;window.fixture.scrollStep(1);});
   await weak.waitFor({state:'visible'});
   const unchanged=()=>page.evaluate(()=>{const log=document.getElementById('ordinaryNetworkPrivateChatLog');return log.children.length===window.fixture.priorRows.length&&Array.from(log.children).every((n,i)=>n===window.fixture.priorRows[i])&&log.scrollTop===window.fixture.priorScroll;});
   assert.equal(await unchanged(),true,'unrelated NPC text must not recreate or scroll selected history');
   await page.evaluate(()=>{const log=document.getElementById('ordinaryNetworkPrivateChatLog');log.scrollTop=19;window.fixture.priorRows=Array.from(log.children);window.fixture.priorScroll=log.scrollTop;window.fixture.oldContact=document.querySelector('[data-npc-contact="npc_rin"]');window.fixture.scrollStep(2);});
   await page.waitForFunction(()=>!window.fixture.oldContact.isConnected);
   assert.equal(await unchanged(),true,'unrelated NPC sticker must not recreate or scroll selected history');
   await page.evaluate(()=>window.fixture.scrollStep(3));await log.getByText('Scroll fixture 17',{exact:true}).waitFor({state:'visible'});
   assert.equal(await page.evaluate(()=>{const log=document.getElementById('ordinaryNetworkPrivateChatLog');return log.children.length===15&&log.firstElementChild!==window.fixture.priorRows[0]&&Math.abs(log.scrollHeight-log.clientHeight-log.scrollTop)<2;}),true);
   const oldRow=await log.locator('article').first().elementHandle();await contact().click();assert.equal(await oldRow.evaluate(n=>n.isConnected),false,'explicit same selection rebuilds');
   await weak.click();assert.equal(await log.locator('[data-npc-sticker-id]').count(),1);assert.equal(await log.getByText('Scroll fixture 15',{exact:true}).count(),1);assert.equal(await log.getByText('Scroll fixture 17',{exact:true}).count(),0);
   await page.getByRole('button',{name:'🏆 Трофеи',exact:true}).click();await log.getByText('Здесь появятся карточки твоих завершённых споров.',{exact:true}).waitFor({state:'visible'});assert.equal(await log.locator('article').count(),0);
   await contact().click();assert.equal(await log.locator('[data-npc-reaction-id]').count(),15);await page.getByRole('button',{name:'Чарли',exact:true}).click();assert.equal(await log.getByText(human.content.text,{exact:true}).count(),1);assert.equal(await log.locator('[data-npc-reaction-id],[data-npc-sticker-id]').count(),0);await contact().click();assert.equal(await log.locator('[data-npc-reaction-id]').count(),15);assert.equal(await page.evaluate(()=>window.fixture.sends),0);
   assert.deepEqual(errors,[]);
   console.log(tree+' ORDINARY_NPC_UNRELATED_POLL_SCROLL_BROWSER_PASS');
   await page.goto(origin+'/?case=npc-familiar',{waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();
   assert.equal(await log.getByText(npcText,{exact:true}).count(),1);
   await page.evaluate(()=>window.fixture.familiarStep(1));await weak.waitFor({state:'visible'});
   const boundedEmpty=log.getByText('В этой части истории пока нет сообщений.',{exact:true});await boundedEmpty.waitFor({state:'visible'});
   assert.equal(await contact().getAttribute('aria-pressed'),'true');assert.equal(await log.locator('article').count(),0);assert.equal(await page.getByRole('button',{name:'Стикеры',exact:true}).isVisible(),true);
   await weak.click();assert.equal(await log.locator('[data-npc-reaction-id]').count(),50);await contact().click();assert.equal(await boundedEmpty.count(),1);
   // Explicitly serve the same bounded mailbox from a fresh document; no cached UI contacts.
   await page.goto(origin+'/?case=npc-familiar&historical=1',{waitUntil:'domcontentloaded'});await page.reload({waitUntil:'domcontentloaded'});await contact().waitFor({state:'visible'});await contact().click();await boundedEmpty.waitFor({state:'visible'});
   await page.evaluate(()=>window.fixture.familiarStep(2));await contact().waitFor({state:'hidden'});assert.equal(await boundedEmpty.count(),0);assert.equal(await log.locator('article').count(),0);
   await page.evaluate(()=>window.fixture.familiarStep(3));await contact().waitFor({state:'visible'});await contact().click();await boundedEmpty.waitFor({state:'visible'});
   await page.evaluate(()=>window.fixture.familiarStep(5));await contact().waitFor({state:'hidden'});assert.equal(await boundedEmpty.count(),0);assert.equal(await weak.count(),0);assert.equal(await page.getByRole('button',{name:'Стикеры',exact:true}).isVisible(),false);
   await page.evaluate(()=>window.fixture.familiarStep(3));await weak.waitFor({state:'visible'});await weak.click();assert.equal(await log.locator('[data-npc-reaction-id]').count(),50);
   await page.getByRole('button',{name:'Стикеры',exact:true}).click();await page.locator('.ordinary-network-sticker-picker').waitFor({state:'visible'});
   await page.evaluate(()=>window.fixture.familiarStep(6));await weak.waitFor({state:'hidden'});assert.equal(await contact().count(),0);assert.equal(await log.locator('article').count(),0);assert.equal(await page.getByRole('button',{name:'Стикеры',exact:true}).isVisible(),false);await page.locator('.ordinary-network-sticker-picker').waitFor({state:'hidden'});
   await page.evaluate(()=>window.fixture.familiarStep(3));await contact().waitFor({state:'visible'});await contact().click();await boundedEmpty.waitFor({state:'visible'});
   await page.evaluate(()=>window.fixture.familiarStep(4));await contact().waitFor({state:'hidden'});assert.equal(await boundedEmpty.count(),0);await weak.click();assert.equal(await log.locator('[data-npc-reaction-id]').count(),50);
   assert.equal(await page.evaluate(()=>window.fixture.sends),0);assert.deepEqual(errors,[]);
   console.log(tree+' ORDINARY_NPC_FAMILIAR_CONTACT_BOUNDARY_BROWSER_PASS');
  }finally{await ctx.close();await new Promise(resolve=>server.close(resolve));}
 }
}finally{await browser.close();}

// Run the separate ordinary private-composer reconnect component only in the
// existing Chromium product job. Earlier mirror checks and cleanup are complete.
if(engine==='chromium'){
 const {spawnSync}=await import('node:child_process');
 const reconnect=fileURLToPath(new URL('./private-composer-reconnect.test.mjs',import.meta.url));
 const run=spawnSync(process.execPath,['--test',reconnect],{
  cwd:path.resolve(root),
  env:{...process.env,ASYNC_SCENE_625_REPO:path.resolve(root)},
  stdio:'inherit'
 });
 if(run.error)throw run.error;
 assert.equal(run.status,0,'ordinary private composer reconnect component failed');
}
