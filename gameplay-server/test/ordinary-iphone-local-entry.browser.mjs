// Local Chromium virtual passkey + genuine signed ordinary admission. No phone,
// hosted service, pre-inserted identities or real accounts are involved.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,sep,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import https from 'node:https';
import {chromium} from 'playwright';
import '../../docs/conflict/tactical-resolver.js';
import '../../docs/conflict/tactical-lifecycle.js';
import {createOrdinaryIphoneLocalEntryDraft,IPHONE_FIXTURE_PERSON} from '../staging/ordinary-iphone-local-entry-draft.mjs';
import {openIphoneLocalFixture} from './ordinary-iphone-local-fixture.mjs';
const npcStickers=process.env.ORDINARY_IPHONE_LOCAL_NPC_STICKERS==='1';
const {sql,db,row}=await openIphoneLocalFixture({npcStickers});
const tmp=mkdtempSync(join(tmpdir(),'ordinary-iphone-local-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',join(tmp,'key.pem'),'-out',join(tmp,'cert.pem')],{stdio:'ignore'});
const staticRoot=resolve(new URL('../../docs/',import.meta.url).pathname);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.mp3':'audio/mpeg'};
let env,app,origin,browser,issuedByButton;
let startRequests=0;
const server=https.createServer({key:readFileSync(join(tmp,'key.pem')),cert:readFileSync(join(tmp,'cert.pem'))},async(req,res)=>{
 try{
  const url=new URL(req.url,origin);
  if(url.pathname==='/start-test'){
   if(req.method!=='POST'||req.headers.origin!==origin||url.search)return res.writeHead(403,{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).end();
   startRequests++;const invite=await app.issueOwnerInvite({expiresInMs:600000});
   if(invite.outcome!=='issued')return res.writeHead(409,{'Cache-Control':'no-store'}).end();
   issuedByButton=invite;return res.writeHead(303,{Location:invite.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}).end();
  }
  if(url.pathname.startsWith('/v1/')){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const request=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
   const response=await app.fetch(request,env);res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()));
  }
  let file;if(url.pathname==='/')file=new URL('../staging/ordinary-iphone-local-entry.html',import.meta.url);
  else if(url.pathname==='/ordinary-iphone-local-client.js')file=new URL('../staging/ordinary-iphone-local-client.js',import.meta.url);
  else if(url.pathname==='/ordinary-iphone-local-invited-entry.js')file=new URL('../staging/ordinary-iphone-local-invited-entry.js',import.meta.url);
  else if(url.pathname.startsWith('/AsyncScene/')){file=resolve(staticRoot,url.pathname==='/AsyncScene/'?'index.html':url.pathname.slice('/AsyncScene/'.length));if(!file.startsWith(staticRoot+sep))return res.writeHead(404).end();}
  else return res.writeHead(404).end();
  try{let bytes=readFileSync(file);if(url.pathname==='/'){bytes=Buffer.from(bytes.toString('utf8').replace('id="openOrdinary"',npcStickers?'id="openOrdinary" data-fixture-npc-stickers="true"':'id="openOrdinary"').replace('<div id="chatHeader">','<form id="startTest" method="POST" action="/start-test"><button type="submit">Подготовить тестовую базу и начать один закрытый тест</button></form><script>if(location.hash)document.getElementById("startTest").hidden=true;</script><div id="chatHeader">'));}res.writeHead(200,{'Content-Type':mime[extname(file instanceof URL?file.pathname:file)]||'application/octet-stream','Cache-Control':'no-store','Referrer-Policy':url.pathname==='/'?'same-origin':'no-referrer'});return res.end(bytes);}catch{return res.writeHead(404).end();}
 }catch(e){console.error('local fixture error',e.message);return res.writeHead(500).end();}
});
try{
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'localhost',ok)});origin='https://localhost:'+server.address().port;
 env={DB:db,ORDINARY_STAGING_ONLY:'fictional-ordinary-staging',ORDINARY_STAGING_DATASET:'disposable-fictional-equal-cycle-v4',ORDINARY_STAGING_IPHONE_ENTRY:'fictional-iphone-local-v1',ALLOWED_ORIGIN:origin,SIGNED_VOTE_API_ORIGIN:origin,SIGNED_VOTE_MAX_CLOCK_SKEW_MS:'300000',SIGNED_VOTE_MAX_BODY_BYTES:'4096',COMMIT_WINDOW_MS:'600000',SOCIAL_VOTE_QUORUM:'7',SOCIAL_VOTE_DURATION_MS:'60000'};
 if(npcStickers)Object.assign(env,{ORDINARY_STAGING_PRIVATE_NPC_REPLIES:'fictional-private-npc-replies-v1',ORDINARY_STAGING_PRIVATE_NPC_STICKERS:'fictional-private-npc-stickers-v1'});
 const options={env,gameKey:randomBytes(32).toString('base64url'),authorizeOwnerIssuance:async()=>true};
 assert.throws(()=>createOrdinaryIphoneLocalEntryDraft({...options,env:{...env,ORDINARY_STAGING_IPHONE_ENTRY:'other'}}));
 assert.throws(()=>createOrdinaryIphoneLocalEntryDraft({...options,env:{...env,ALLOWED_ORIGIN:'https://example.invalid',SIGNED_VOTE_API_ORIGIN:'https://example.invalid'}}));
 app=createOrdinaryIphoneLocalEntryDraft(options);
 assert.equal((await app.fetch(new Request(origin+'/v1/me'),{...env})).status,503);
 assert.equal((await app.fetch(new Request(origin+'/v1/me'),env)).status,401);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_persons').n,0);
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,0);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,0);
 assert.equal((await app.fetch(new Request(origin+'/v1/owner/invite'),env)).status,404);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_registration_invites').n,0);
 browser=await chromium.launch({...(process.env.ORDINARY_CHROMIUM_EXECUTABLE?{executablePath:process.env.ORDINARY_CHROMIUM_EXECUTABLE}:{}),headless:true});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:430,height:932},isMobile:true,hasTouch:true});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const cdp=await context.newCDPSession(page);await cdp.send('WebAuthn.enable');await cdp.send('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',transport:'internal',hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
 await page.goto(origin+'/');
 const startResponse=page.waitForResponse(r=>r.url()===origin+'/start-test'&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Подготовить тестовую базу и начать один закрытый тест'}).click();
 assert.equal((await startResponse).status(),303);
 assert.equal(startRequests,1);assert.equal(issuedByButton?.outcome,'issued');
 await page.waitForURL(issuedByButton.href);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_registration_invites').n,1);
 assert.equal((await app.issueOwnerInvite({expiresInMs:600000})).outcome,'rejected');
 console.log('ORDINARY_IPHONE_LOCAL_START_BUTTON_NATIVE_PASS');
 await page.getByRole('button',{name:'Начать вход'}).click();
 await page.getByRole('button',{name:'Создать ключ входа'}).click({timeout:15000});
 await page.getByRole('button',{name:'Подтвердить вход'}).click({timeout:15000});
 await page.getByText('Устройство подтверждено.').waitFor({timeout:15000});
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_persons').n,1);assert.equal(row('SELECT person_id FROM gameplay_persons').person_id,IPHONE_FIXTURE_PERSON);
 assert.equal(row('SELECT COUNT(*) AS n FROM gameplay_identity_sessions').n,1);
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,0);
 const mailbox=()=>page.waitForResponse(r=>r.url().startsWith(origin+'/v1/ordinary/private-messages?')&&r.request().method()==='GET'&&r.ok());
 const assertMailbox=async response=>{
  const data=await (await response).json();
  assert.ok(Array.isArray(data.messages));
  if(npcStickers)assert.deepEqual(data.npcStickers,[]);
  else assert.equal(Object.hasOwn(data,'npcStickers'),false);
 };
 const firstMailbox=mailbox();
 await page.getByRole('button',{name:'Открыть сетевую игру'}).click();
 await page.waitForURL('**/AsyncScene/');
 await page.waitForFunction(()=>document.getElementById('ordinaryNetworkTitle')?.textContent==='Сетевой режим'&&document.getElementById('mePoints')?.textContent==='10',{},{timeout:20000});
 const stickerFlags=()=>page.evaluate(()=>{const c=window.Game.SocialConfig.ordinaryDraftConfig();return [c.stickerChat===true,c.npcPrivateStickers===true];});
 assert.deepEqual(await stickerFlags(),[npcStickers,npcStickers]);
 await assertMailbox(firstMailbox);
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,1);
 assert.equal(row('SELECT person_id FROM ordinary_draft_profile_admission').person_id,IPHONE_FIXTURE_PERSON);
 assert.equal(row("SELECT points FROM ordinary_draft_progress WHERE actor_id=?",'ordinary-network-'+IPHONE_FIXTURE_PERSON).points,10);
 const secondMailbox=mailbox();
 await page.reload();await page.waitForFunction(()=>document.getElementById('ordinaryNetworkTitle')?.textContent==='Сетевой режим'&&document.getElementById('mePoints')?.textContent==='10',{},{timeout:20000});
 assert.equal(row('SELECT COUNT(*) AS n FROM ordinary_draft_profile_admission').n,1);
 assert.deepEqual(await stickerFlags(),[npcStickers,npcStickers]);
 await assertMailbox(secondMailbox);
 assert.deepEqual(errors,[]);
 console.log('ORDINARY_IPHONE_LOCAL_VIRTUAL_PASSKEY_PROFILE_BROWSER_PASS');
 if(npcStickers)console.log('ORDINARY_IPHONE_LOCAL_NPC_STICKER_CAPABILITY_BROWSER_PASS');
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));sql.close();rmSync(tmp,{recursive:true,force:true});}
