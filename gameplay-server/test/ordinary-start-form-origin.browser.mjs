// Browser-only loopback HTTPS test. No accounts, live endpoints or game state.
import assert from 'node:assert/strict';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
const engine=process.env.BROWSER_ENGINE||'chromium';
assert(['chromium','webkit'].includes(engine));
const tmp=mkdtempSync(join(tmpdir(),'ordinary-start-form-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',join(tmp,'key.pem'),'-out',join(tmp,'cert.pem')],{stdio:'ignore'});
const seen=[];let origin,browser;
const server=https.createServer({key:readFileSync(join(tmp,'key.pem')),cert:readFileSync(join(tmp,'cert.pem'))},(req,res)=>{
 const url=new URL(req.url,origin);
 if(req.method==='POST'&&url.pathname==='/start-test'){
  const source=req.headers.origin??null;const accepted=source===origin&&!url.search;
  seen.push({source,accepted});res.writeHead(accepted?200:403,{'Content-Type':'text/plain','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});return res.end(accepted?'accepted':'denied');
 }
 if(req.method!=='GET'||!['/before','/after','/fetch'].includes(url.pathname))return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':url.pathname==='/after'?'same-origin':'no-referrer'});
 if(url.pathname==='/fetch')return res.end('<button id="start">Start</button><p id="status"></p><script>document.querySelector("#start").onclick=async()=>{const r=await fetch("/start-test",{method:"POST",mode:"cors",credentials:"same-origin",cache:"no-store"});document.querySelector("#status").textContent=await r.text();}</script>');
 return res.end('<form method="POST" action="/start-test"><button type="submit">Start</button></form>');
});
try{
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'localhost',ok);});origin='https://localhost:'+server.address().port;
 const type=engine==='webkit'?webkit:chromium;
 browser=await type.launch({headless:true,...(engine==='chromium'&&process.env.ORDINARY_CHROMIUM_EXECUTABLE?{executablePath:process.env.ORDINARY_CHROMIUM_EXECUTABLE}:{})});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:430,height:932},...(engine==='webkit'?{isMobile:true,hasTouch:true}:{hasTouch:true})});
 const page=await context.newPage();
 for(const path of ['/before','/after','/fetch']){
  await page.goto(origin+path);
  const response=page.waitForResponse(r=>r.url()===origin+'/start-test'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Start'}).click();const reply=await response;
  if(path!=='/fetch')await page.waitForURL(origin+'/start-test');else await page.getByText('accepted',{exact:true}).waitFor();
  assert.equal(reply.status(),path==='/before'?403:200,`${engine} ${path}`);
 }
 assert.equal(seen.length,3);assert.notEqual(seen[0].source,origin);assert.deepEqual(seen.slice(1).map(x=>x.source),[origin,origin]);assert.deepEqual(seen.map(x=>x.accepted),[false,true,true]);
 console.log(`${engine} ORDINARY_START_FORM_ORIGIN_BROWSER_PASS`);
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));rmSync(tmp,{recursive:true,force:true});}
