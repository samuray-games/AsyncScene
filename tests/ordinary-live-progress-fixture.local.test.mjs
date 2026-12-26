import test from 'node:test';
import assert from 'node:assert/strict';
import {openFictionalProgressFixture} from './ordinary-live-progress-fixture.local.mjs';
function response(f){let status,body;assert.equal(f.respond({url:'/__fictional-own-progress',method:'GET'},{writeHead:n=>{status=n;},end:s=>{body=JSON.parse(s);}}),true);return {status,body};}
for(const side of ['A','B'])test('fixed fictional own progress '+side+' from existing persisted world, before and after actual lifecycle',t=>{
 const f=openFictionalProgressFixture(side);t.after(()=>f.close());
 const baseline=f.read(),before=response(f);assert.equal(before.status,200);assert.equal(before.body.kind,'available');assert.equal(before.body.progress.points,10);assert.equal(before.body.progress.wins,0);assert.deepEqual(f.read(),baseline);
 assert.equal(f.settle().kind,'saved');const after=f.read(),read=response(f);assert.equal(read.body.kind,'available');assert.equal(read.body.progress.points,side==='A'?12:8);assert.equal(read.body.progress.wins,side==='A'?1:0);assert.equal(read.body.progress.rep,side==='A'?1:0);assert.equal(after.results[0].recognizedOutcome,'A_WIN');assert.deepEqual(f.read(),after);
 assert.equal(f.settle().kind,'replayed');assert.deepEqual(response(f),read);assert.deepEqual(f.read(),after);
 f.setAvailable(false);assert.deepEqual(response(f),{status:503,body:{kind:'unavailable'}});assert.deepEqual(f.read(),after);
 f.setAvailable(true);assert.deepEqual(response(f),read);
});

test('actual local loopback read delivers the persisted normal result, not stored DTO',async t=>{
 const f=openFictionalProgressFixture('A');
 const {createServer}=await import('node:http');
 const server=createServer((req,res)=>{if(!f.respond(req,res)){res.writeHead(404);res.end();}});
 t.after(async()=>{await new Promise(resolve=>server.close(()=>resolve()));f.close();});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const url='http://127.0.0.1:'+server.address().port+'/__fictional-own-progress';
 const read=async()=>{const r=await fetch(url,{cache:'no-store'});return {status:r.status,body:await r.json()};};
 const before=await read();assert.equal(before.status,200);assert.equal(before.body.progress.points,10);
 assert.equal(f.settle().kind,'saved');const persisted=f.read();const after=await read();assert.equal(after.status,200);assert.equal(after.body.progress.points,12);assert.equal(after.body.progress.wins,1);
 assert.deepEqual(f.read(),persisted);f.setAvailable(false);assert.deepEqual(await read(),{status:503,body:{kind:'unavailable'}});assert.deepEqual(f.read(),persisted);
});
