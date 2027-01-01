import test from "node:test";import assert from "node:assert/strict";import{createRecorder}from"./recorder.mjs";import{attachBrowserObservers}from"./browser-observers.mjs";import{parseTrace}from"./trace-parser.mjs";
function surface(){const events=new Map();return{events,addEventListener(k,f){events.set(k,f);},removeEventListener(k,f){if(events.get(k)===f)events.delete(k);},emit(k,data={}){events.get(k)?.(data)}}}
test("explicit test opt-in, passive observations, safe unknown clicks and resource/error types",()=>{
 const document=surface(),window=Object.assign(surface(),{document,performance:{getEntriesByType:()=>[{initiatorType:"script",name:"https://private.example/token",duration:18}]}});
 document.hidden=false;
 let ticks=0;const recorder=createRecorder({mode:"owner_test",runId:"run-00000052",build:"fixture-00000052",now:()=>++ticks});
 assert.equal(attachBrowserObservers({window,recorder,mode:"production"}).kind,"disabled");
 assert.equal(document.events.size,0);
 const handle=attachBrowserObservers({window,recorder,mode:"owner_test"});assert.equal(handle.kind,"installed");assert.equal(attachBrowserObservers({window,recorder,mode:"owner_test"}).kind,"already_installed");
 document.emit("click",{target:{closest:()=>({id:"btnSend",getAttribute:()=>null,textContent:"secret message",value:"secret value"})}});
 document.emit("click",{target:{closest:()=>({id:"some-private-action",getAttribute:()=>null})}});
 document.hidden=true;document.emit("visibilitychange");document.hidden=false;document.emit("visibilitychange");
 window.emit("pageshow",{persisted:true});window.emit("error",{target:{tagName:"IMG"},message:"secret url"});window.emit("error",{target:window,message:"private error"});window.emit("unhandledrejection",{reason:"secret"});
 const report=recorder.snapshot();assert.equal(report.rejected,0);assert.equal(report.events.filter(e=>e.eventCode==="UI.CLICK").length,2);
 assert.ok(report.events.some(e=>e.actionCode==="CHAT_SEND"&&e.outcome==="UNKNOWN"));assert.ok(report.events.some(e=>e.actionCode==="UNMAPPED"));
 assert.ok(report.events.some(e=>e.eventCode==="BOOT.RESOURCE"&&e.resourceClass==="SCRIPT"&&e.outcome==="UNKNOWN"));
 assert.ok(report.events.some(e=>e.eventCode==="ERROR.RESOURCE"&&e.resourceClass==="IMAGE"&&e.outcome==="FAIL"));
 assert.ok(report.events.some(e=>e.eventCode==="WORLD.BFCACHE_RETURN"&&e.outcome==="UNKNOWN"));
 const raw=JSON.stringify(report);for(const secret of ["private.example","secret","some-private-action","private error"])assert.equal(raw.includes(secret),false);
 assert.equal(parseTrace(report.events).rejected.length,0);
 const before=recorder.snapshot().events.length;handle.dispose();document.emit("click",{});assert.equal(recorder.snapshot().events.length,before);assert.equal(document.events.size,0);assert.equal(window.events.size,0);
});
