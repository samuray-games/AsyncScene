// Ordinary local world + actual UI append seams, no network or real profiles.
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
 const chat=read(tree,'ui/ui-core.js'),a=chat.indexOf('  function pushChat({ name, text'),b=chat.indexOf('  UI.pushChat = pushChat;',a)+'  UI.pushChat = pushChat;'.length;
 const dm=read(tree,'ui/ui-dm.js'),c=dm.indexOf('  function dmPushLine('),e=dm.indexOf('  UI.dmPushLine = dmPushLine;',c)+'  UI.dmPushLine = dmPushLine;'.length;
 assert.ok(a>=0&&b>a&&c>=0&&e>c);
 vm.runInContext('(function(){const S=Game.__S,UI=Game.UI;const nowHHMM=()=>UI.nowHHMM();const getPlayerByName=name=>Object.values(S.players).find(p=>p.name===name);const isCopSpeaker=()=>false;const normalizePublic=x=>String(x);'+chat.slice(a,b)+'})()',context,{filename:'exact-public-append.js'});
 vm.runInContext('(function(){const UI=Game.UI,getS=()=>Game.__S,refreshDmHeader=()=>{};'+dm.slice(c,e)+'})()',context,{filename:'exact-dm-append.js'});
 // Existing complete loop owner installs its actual player-reaction wrapper.
 vm.runInContext(read(tree,'ui/ui-loops.js'),context,{filename:'ui-loops.js'});
 return {Game,S,store,resume,hide:()=>listeners.get('pagehide')?.({persisted:false})};
}
const stats=({Game,S})=>copy({points:S.me.points,rep:S.rep,wins:S.me.wins,influence:S.me.influence,ledger:Game.__D.moneyLog,battles:S.battles.length,events:S.events.length,reward:S.points.lastChatRewardAt,total:Game._ConflictEconomy.sumPointsSnapshot().total});
function openOrdinary(f){const {S}=f,peer=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd');assert.ok(peer);
 // Ordinary existing thread state in the native local fixture, not a real player account.
 S.dm.open=true;S.dm.activeId=peer.id;S.dm.withId=peer.id;return peer;
}
for(const tree of ['docs','AsyncScene/Web'])test(tree+' exact ordinary sticker append, previous save compatibility and native reload',()=>{
 const original=fresh(tree);assert.equal(original.resume.kind,'missing');
 assert.equal(original.Game.OrdinaryWorld.captureConfirmed().kind,'saved');assert.equal(original.hide().kind,'saved');
 const previous=JSON.parse(original.store.get(key));assert.equal(Object.hasOwn(previous.checkpoint.state,'ordinaryDmHistory'),false);
 const f=fresh(tree,original.store),{Game,S}=f;
 assert.equal(f.resume.kind,'ready');assert.equal(Game.OrdinaryStickers.eligible(S),true);
 const peer=openOrdinary(f);
 Game.UI.dmPushLine(peer.id,name,'обычная локальная реплика');
 Game.__A.pushDm(peer.id,peer.name,'штатный входящий ответ',{playerId:peer.id});
 const before=stats(f),chat=S.chat.length,dm=S.dm.logs[peer.id].length;
 const previousPlayerMessageAt=S.lastPlayerMessageAt,previousNonces=copy(S.chatAutoReplyNonceByMessageId||{});
 assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0001'),true);
 assert.equal(Game.OrdinaryStickers.send('dm',peer.id,'046-0002'),true);
 assert.equal(S.chat.length,chat+1);assert.equal(S.dm.logs[peer.id].length,dm+1);
 const publicRow=copy(S.chat.at(-1)),thread=copy(S.dm.logs[peer.id]);
 assert.equal(publicRow.stickerId,'046-0001');assert.equal(publicRow.text,'');assert.equal(publicRow.speakerId,'me');
 assert.equal(thread.at(-1).stickerId,'046-0002');assert.equal(thread.at(-1).text,'');
 assert.deepEqual(stats(f),before);
 assert.equal(S.lastPlayerMessageAt,previousPlayerMessageAt);
 assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),previousNonces);
 assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 const recorded=JSON.parse(f.store.get(key)).checkpoint.state;
 assert.deepEqual(recorded.ordinaryDmHistory,{[peer.id]:thread});
 assert.deepEqual(recorded.chat.at(-1),publicRow);
 // Ordinary valid lifecycle close uses the same native checkpoint, not injected JSON.
 assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);
 assert.equal(restored.resume.kind,'ready');assert.deepEqual(copy(restored.S.chat.at(-1)),publicRow);
 assert.deepEqual(copy(restored.S.dm.logs[peer.id]),thread);assert.equal(restored.S.dm.open,false);
 assert.deepEqual(stats(restored),before);
});
for(const tree of ['docs','AsyncScene/Web'])test(tree+' bounded sticker-bearing local thread projection retains visible context',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f;
 for(let i=0;i<121;i++)Game.UI.dmPushLine(peer.id,name,'обычная реплика '+i);
 assert.equal(Game.OrdinaryStickers.send('dm',peer.id,'046-0012'),true);
 assert.equal(S.dm.logs[peer.id].length,120);assert.equal(S.dm.logs[peer.id][0].text,'обычная реплика 2');
 const unrelated=Object.values(S.players).find(p=>p.npc===true&&p.role==='crowd'&&p.id!==peer.id);assert.ok(unrelated);
 Game.UI.dmPushLine(unrelated.id,name,'отдельная обычная беседа');
 const projection=copy(Game.OrdinaryStickers.captureDmHistory(S));
 assert.deepEqual(Object.keys(projection),[peer.id]);assert.equal(projection[peer.id].length,120);
 assert.equal(Game.OrdinaryStickers.validDmHistory(projection,S.players,name),true);
 assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' long existing plain DM remains exact alongside sticker and after native restore',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f;
 const longText='я'.repeat(10001);
 Game.UI.dmPushLine(peer.id,name,longText);
 const before=stats(f);
 assert.equal(Game.OrdinaryStickers.send('dm',peer.id,'046-0003'),true);
 assert.equal(Game.OrdinaryWorld.captureStatus().kind,'saved');
 const thread=copy(S.dm.logs[peer.id]);
 assert.equal(thread[0].text,longText);assert.equal(thread[1].stickerId,'046-0003');
 assert.deepEqual(JSON.parse(f.store.get(key)).checkpoint.state.ordinaryDmHistory[peer.id],thread);
 assert.equal(f.hide().kind,'saved');const restored=fresh(tree,f.store);
 assert.equal(restored.resume.kind,'ready');assert.deepEqual(copy(restored.S.dm.logs[peer.id]),thread);
 assert.deepEqual(stats(restored),before);
});

for(const tree of ['docs','AsyncScene/Web'])test(tree+' actual existing chat reaction wrapper still reacts to ordinary text, not sticker',()=>{
 const f=fresh(tree),peer=openOrdinary(f),{Game,S}=f,oldPicker=Game.NPC.pickReactingNpc,oldGenerate=Game.NPC.generateReactionToMe;
 assert.equal(typeof oldGenerate,'function');
 let generated=0;
 // Select a real ordinary NPC in the fixture; delegate the actual generator.
 Game.NPC.pickReactingNpc=()=>peer;
 Game.NPC.generateReactionToMe=(...args)=>{generated++;return oldGenerate(...args);};
 try{
  const initial=S.chat.length,oldAt=S.lastPlayerMessageAt;
  assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0004'),true);
  assert.equal(S.chat.length,initial+1);assert.equal(generated,0);assert.equal(S.lastPlayerMessageAt,oldAt);
  const id='ordinary-text-control';
  Game.UI.pushChat({name,speakerId:'me',text:'обычная реплика',id});
  assert.equal(generated,1);assert.ok(Number.isFinite(S.lastPlayerMessageAt));
  assert.equal(S.chat.filter(row=>row.id===id).length,1);
  assert.equal(S.chat.filter(row=>row.sourceTag==='player_reaction').length,1);
 }finally{Game.NPC.pickReactingNpc=oldPicker;Game.NPC.generateReactionToMe=oldGenerate;}
});


// The exact ordinary boot owner does not open a checkpoint for a manually
// chosen name without the matching generated-name key. The same normal local
// append seams still deliver messages in this active fictional session.
for(const tree of ['docs','AsyncScene/Web'])test(tree+' manually named local play sends stickers with missing or different generated nickname, no save attempt',()=>{
 const original=fresh(tree);assert.equal(original.Game.OrdinaryWorld.captureConfirmed().kind,'saved');assert.equal(original.hide().kind,'saved');
 const previous=new Map(original.store),foreignKey='AsyncScene_ordinary_world_v1:'+encodeURIComponent('Fictional older save');
 for(const generatedName of [null,'Fictional older save']){
  const f=fresh(tree,new Map(previous),generatedName),peer=openOrdinary(f),{Game,S}=f;
  assert.equal(f.resume.kind,'not-eligible');assert.equal(Game.OrdinaryHistory.forState(S),null);
  const owner=Game.OrdinaryWorld;let captures=0;
  Game.OrdinaryWorld={...owner,captureConfirmed(){captures++;return owner.captureConfirmed();}};
  const before=stats(f),storage=[...f.store],chat=S.chat.length,at=S.lastPlayerMessageAt,nonces=copy(S.chatAutoReplyNonceByMessageId||{});
  assert.equal(Game.OrdinaryStickers.eligible(S),true);
  assert.equal(Game.OrdinaryStickers.send('chat',null,'046-0001'),true);
  assert.equal(Game.OrdinaryStickers.send('dm',peer.id,'046-0002'),true);
  assert.equal(S.chat.length,chat+1);assert.equal(S.chat.at(-1).stickerId,'046-0001');assert.equal(S.chat.at(-1).text,'');
  assert.equal(S.dm.logs[peer.id].at(-1).stickerId,'046-0002');assert.equal(S.dm.logs[peer.id].at(-1).text,'');
  assert.equal(captures,0);assert.deepEqual([...f.store],storage);assert.equal(f.store.get(key),previous.get(key));assert.equal(f.store.has(foreignKey),false);
  assert.deepEqual(stats(f),before);assert.equal(S.lastPlayerMessageAt,at);assert.deepEqual(copy(S.chatAutoReplyNonceByMessageId||{}),nonces);
  assert.equal(f.hide(),undefined);assert.deepEqual([...f.store],storage);
 }
});
