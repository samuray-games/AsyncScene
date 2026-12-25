// Ordinary local world + actual existing composer/edit seams, fictional local profile only.
import fs from 'node:fs';import vm from 'node:vm';import path from 'node:path';import {fileURLToPath} from 'node:url';import test from 'node:test';import assert from 'node:assert/strict';
const candidate=fileURLToPath(new URL('../',import.meta.url)),fallback=process.env.POLEMIA_STICKER_BASE||candidate;
const read=(tree,file)=>{const f=path.join(candidate,tree,file);return fs.readFileSync(fs.existsSync(f)?f:path.join(fallback,tree,file),'utf8');};
const name='Fictional sticker player',key='AsyncScene_ordinary_world_v1:'+encodeURIComponent(name);
const copy=v=>JSON.parse(JSON.stringify(v));
function fresh(tree,existing,generatedName=name){
 const store=existing||new Map(),listeners=new Map(),Game={};
 if(generatedName===null)store.delete('AsyncScene_direct_default_nickname_v1');else store.set('AsyncScene_direct_default_nickname_v1',generatedName);
 const context={Game,addEventListener:(n,fn)=>listeners.set(n,fn),location:{origin:'http://127.0.0.1:1234',hostname:'127.0.0.1',pathname:'/AsyncScene/'},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},Date,Math,console:{log(){},warn(){},error(){}},URLSearchParams,setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){}};
 context.window=context;vm.createContext(context);
 for(const file of ['util.js','social/social-config.js','ordinary-world.js','ui/ordinary-stickers.js','data.js','state.js','npcs.js','conflict/local-draft-duel.js','conflict/conflict-core.js','conflict/conflict-economy.js','events.js','conflict/tactical-resolver.js','conflict/tactical-lifecycle.js','ui/ordinary-history.js','ordinary-territory.js'])vm.runInContext(read(tree,file),context,{filename:file});
 const S=Game.__S,resume=Game.OrdinaryWorld.resumeAtBoot(name);
 const matching=generatedName===name;
 if(matching){
  assert.ok(['missing','ready'].includes(resume.kind),JSON.stringify(resume));
  assert.equal(Game.OrdinaryWorld.beginSession(name).kind,'saved');
 }else assert.equal(resume.kind,'not-eligible');
 if(resume.kind!=='ready')Game.__A.seedPlayers();
 S.me.name=name;S.flags.started=true;
 Game.UI={S,requestRenderAll(){},nowHHMM(){return '12:00'}};
 // Exact append implementations, not fake data writers.
 const chat=read(tree,'ui/ui-core.js'),a=chat.indexOf('  function normalizePublic(text)'),b=chat.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 const dm=read(tree,'ui/ui-dm.js'),c=dm.indexOf('  function dmPushLine('),e=dm.indexOf('  UI.dmPushLine = dmPushLine;',c)+'  UI.dmPushLine = dmPushLine;'.length;
 assert.ok(a>=0&&b>a&&c>=0&&e>c);
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>UI.nowHHMM();const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;'+chat.slice(a,b)+'})()',context,{filename:'exact-public-append.js'});
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{};'+dm.slice(c,e)+'})()',context,{filename:'exact-dm-append.js'});
 // Existing complete loop owner installs its actual player-reaction wrapper.
 vm.runInContext(read(tree,'ui/ui-loops.js'),context,{filename:'ui-loops.js'});
 // Extract the exact ordinary edit and real send-handler from the actual UI
 // module. A single fictional input is the only DOM substitute.
 const source=read(tree,'ui/ui-chat.js'),own=source.indexOf('  const OWN_ORDINARY_TEXT ='),ownEnd=source.indexOf('  let ownEditDialog',own),send=source.indexOf('  UI.sendChat = () => {'),sendEnd=source.indexOf('  };',send)+'  };'.length;
 assert.ok(own>=0&&ownEnd>own&&send>=0&&sendEnd>send);
 context.input={value:""};
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,$=()=>input;'+source.slice(own,ownEnd)+';'+source.slice(send,sendEnd)+';window.fixtureOwnText={findEditableOwnText,editOrdinaryOwnText};})()',context,{filename:'exact-ui-chat-own-edit.js'});
 return {Game,S,store,resume,fixture:context.fixtureOwnText,input:context.input,hide:()=>listeners.get('pagehide')?.({persisted:false})};
}
const stats=({Game,S})=>copy({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,ledger:Game.__D.moneyLog,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt,total:Game._ConflictEconomy.sumPointsSnapshot().total});
function openOrdinary(f){const {S}=f,peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd');assert.ok(peer);
 // Ordinary existing thread state in the native local fixture, not a real player account.
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;return peer;
}

for(const tree of ['docs','AsyncScene/Web'])test(tree+' ordinary composer provenance and edit one native persisted row without resend',()=>{
 const f=fresh(tree),{S,Game,fixture}=f;
 f.input.value='Первая реплика.';Game.UI.sendChat();
 const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');
 assert.ok(row);assert.equal(row.speakerId,'me');assert.equal(row.name,name);assert.equal(row.text,'первая реплика');
 assert.equal(fixture.findEditableOwnText(S,row.id),row);
 const snap=copy(row),prior=stats(f),other=copy(S.chat.filter(m=>m!==row)),at=S.lastPlayerMessageAt,nonces=copy(S.chatAutoReplyNonceByMessageId||{});
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'Новая реплика!'),'saved');
 assert.deepEqual(copy(row),{...snap,text:'новая реплика',edited:true});
 assert.deepEqual(stats(f),prior);assert.deepEqual(copy(S.chat.filter(m=>m!==row)),other);
 assert.equal(S.lastPlayerMessageAt,at);assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),nonces);
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.chat.find(m=>m.id===row.id),copy(row));
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,'первая реплика','другой текст'),'unavailable');
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'   '),'empty');
 const saved=copy(row);assert.equal(f.hide().kind,'saved');
 const restored=fresh(tree,f.store);assert.equal(restored.resume.kind,'ready');
 assert.deepEqual(copy(restored.S.chat.find(m=>m.id===row.id)),saved);
 assert.equal(restored.fixture.findEditableOwnText(restored.S,row.id).edited,true);
 assert.deepEqual(stats(restored),prior);
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' old/other/special rows and unbound local nickname are never made editable',()=>{
 const f=fresh(tree),{S,Game,fixture}=f,peer=openOrdinary(f);
 Game.UI.pushChat({id:'old-own',name,speakerId:'me',text:'старый текст'});
 Game.UI.pushChat({id:'npc',name:peer.name,speakerId:peer.id,text:'обычный НПС'});
 Game.UI.pushChat({id:'system',name:'Система',system:true,text:'событие'});
 assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0001'),true);
 const sticker=S.chat.find(m=>m.stickerId==='046-0001');
 for(const id of ['old-own','npc','system',sticker.id])assert.equal(fixture.findEditableOwnText(S,id),null);
 f.input.value='Обычный текст';Game.UI.sendChat();
 const valid=S.chat.find(m=>m.sourceTag==='ordinary_player_text');assert.ok(valid);
 const before=copy(valid);
 for(const [key,value] of [['battleId','battle'],['eventId','event'],['action','battle'],['speakerId',peer.id],['name',peer.name],['trophyId','trophy'],['stickerId','046-0001']]){
  const prev=valid[key],present=Object.hasOwn(valid,key);valid[key]=value;
  assert.equal(fixture.findEditableOwnText(S,valid.id),null);if(present)valid[key]=prev;else delete valid[key];
 }
 S.chat.push(copy(valid));assert.equal(fixture.findEditableOwnText(S,valid.id),null);S.chat.pop();assert.deepEqual(copy(valid),before);
 const local=fresh(tree,undefined,null);local.input.value='Ручное имя';local.Game.UI.sendChat();
 assert.equal(local.S.chat.some(m=>m.sourceTag==='ordinary_player_text'),false);
 assert.equal(local.resume.kind,'not-eligible');
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' failed native checkpoint restores original edit and bytes; retry after real save succeeds',()=>{
 const f=fresh(tree),{Game,S,fixture}=f;
 f.input.value='Первый текст';Game.UI.sendChat();const row=S.chat.find(m=>m.sourceTag==='ordinary_player_text');
 assert.ok(row);assert.equal(Game.OrdinaryWorld.captureConfirmed().kind,'saved');
 const old=copy(row),snapshot=f.store.get(key),raw=f.store.get(key);
 // Native owner reports storage conflict when its previously observed record
 // changed. The fixture changes only its own disposable storage bytes.
 f.store.set(key,raw+' ');
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'новый текст'),'not-saved');
 assert.deepEqual(copy(row),old);assert.equal(f.store.get(key),raw+' ');
 f.store.set(key,snapshot);
 assert.equal(fixture.editOrdinaryOwnText(S,row.id,row.text,'новый текст'),'saved');
 assert.equal(row.text,'новый текст');assert.equal(row.edited,true);
});
