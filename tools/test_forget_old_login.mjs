import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const origin='https://samuray-games.github.io',path='/AsyncScene/',api='https://polemia-gameplay-prod.raykhalit.workers.dev',old='asynchronia.socialBattles.v1',choice='asynchronia.localPlay.v1';
for(const tree of ['docs','AsyncScene/Web']){
 const source=readFileSync(new URL('../'+tree+'/social/social-config.js',import.meta.url),'utf8');
 const boot=(store,{search='',hash='',host=origin,fail=false}={})=>{
  const nav=[];
  const ctx={URL,location:{origin:host,hostname:new URL(host).hostname,pathname:path,search,hash,assign:u=>nav.push(u)},localStorage:{
   getItem:k=>{if(fail)throw Error('storage');return store.get(k)??null},
   setItem:(k,v)=>{if(fail)throw Error('storage');store.set(k,v)},
   removeItem:k=>{if(fail)throw Error('storage');store.delete(k)}
  }};
  ctx.window=ctx;vm.runInNewContext(source,ctx);
  return {config:ctx.Game.SocialConfig,nav};
 };
 const prior=JSON.stringify({enabled:true,apiOrigin:api});
 test(tree+' explicit local selection preserves existing flag, device/session markers and local save',()=>{
  const store=new Map([[old,prior],['local-save','keep'],['session-marker','keep']]);
  const {config,nav}=boot(store);
  assert.equal(config.read().enabled,true);
  config.openLocalPlay();
  assert.deepEqual(nav,[origin+path+'?play=local&v=safari-local-20261225']);
  assert.equal(store.get(old),prior);assert.equal(store.get('local-save'),'keep');assert.equal(store.get('session-marker'),'keep');
  assert.equal(boot(store).config.read().reason,'FLAG_OFF');
 });
 test(tree+' fresh direct link persists the mode; valid invitation remains explicit network entry',()=>{
  const store=new Map([[old,prior]]);
  assert.equal(boot(store,{search:'?play=local&v=safari-local-20261225'}).config.read().reason,'FLAG_OFF');
  assert.equal(store.get(choice),'1');
  const invite=boot(store,{hash:'#invite='+'a'.repeat(43)});
  assert.equal(invite.config.read().enabled,true);
  assert.equal(invite.config.canOpenLocalPlay(),false);
  invite.config.confirmInvitedEntry(api);
  assert.equal(store.has(choice),false);
  assert.equal(boot(store).config.read().enabled,true);
 });
 test(tree+' old credential forget requires explicit local choice and recognized origin',()=>{
  const store=new Map([[old,prior]]);
  assert.equal(boot(store,{search:'?forgetPilot=1'}).config.legacyApiForLocalForget(),null);
  assert.equal(boot(store,{search:'?play=local&forgetPilot=1'}).config.legacyApiForLocalForget(),api);
  assert.equal(boot(store,{search:'?play=local&forgetPilot=1',hash:'#invite='+'a'.repeat(43)}).config.legacyApiForLocalForget(),null);
  store.set(old,JSON.stringify({enabled:true,apiOrigin:'https://unapproved.example'}));
  assert.equal(boot(store,{search:'?play=local&forgetPilot=1'}).config.legacyApiForLocalForget(),null);
 });
 test(tree+' query works when Safari refuses storage; default remains unchanged',()=>{
  const store=new Map();
  assert.equal(boot(store).config.read().reason,'FLAG_OFF');
  assert.equal(boot(store,{search:'?play=local',fail:true}).config.read().reason,'FLAG_OFF');
  assert.equal(boot(new Map([[old,prior]]),{host:'https://unapproved.example'}).config.canOpenLocalPlay(),false);
 });
}
