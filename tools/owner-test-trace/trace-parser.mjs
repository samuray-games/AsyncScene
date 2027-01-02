/* Standalone prototype; no browser hooks, outbound requests, storage, or live player data. */
const LAYERS = new Set(["ui","client","server","test"]);
const DOMAINS = new Set(["BOOT","IDENTITY","NET","UI","BATTLE","NPC","ECON","OB","WORLD","TIMER","ERROR"]);
const PHASES = new Set(["START","END","RETRY","SKIP","OBSERVE"]);
const OUTCOMES = new Set(["OK","FAIL","TIMEOUT","DENIED","PENDING","SKIPPED","UNKNOWN"]);
const REASONS = new Set(["NONE","UNAVAILABLE","INVALID_STATE","INVALID_INPUT","SESSION_REJECTED","ACCESS_DENIED","NETWORK_ERROR","DEADLINE","SAVE_FAILED","CONFLICT","DUPLICATE","NOT_APPLICABLE","NO_EVIDENCE","INTERNAL","RESOURCE_ERROR"]);
const KNOWN_EVENTS = new Set([
 "BOOT.LOAD","BOOT.RESOURCE","BOOT.READY","IDENTITY.ENTRY","IDENTITY.SESSION","IDENTITY.EXIT",
 "NET.REQUEST","NET.RESPONSE","NET.RETRY","UI.ACTION","UI.PANEL","UI.VISIBLE","UI.CLICK","UI.FOCUS","UI.BACKGROUND","UI.FOREGROUND","UI.PAGE_HIDE","UI.OWN_PUBLIC_APPEND","UI.OWN_DM_APPEND","WORLD.BFCACHE_RETURN","WORLD.CHECKPOINT_READBACK",
 "BATTLE.INVITE","BATTLE.ADMIT","BATTLE.COMMIT","BATTLE.REVEAL","BATTLE.VOTE","BATTLE.SETTLE","BATTLE.ARCHIVE","BATTLE.REMATCH",
 "NPC.SELECT","NPC.REPLY","NPC.DELIVER","NPC.CONTACT","ECON.TRANSFER","ECON.REP","ECON.INFLUENCE",
 "OB.TRIGGER","OB.SAVE","OB.SHOW","OB.DISMISS","WORLD.CHECKPOINT","WORLD.RESTORE","TIMER.ARM","TIMER.FIRE","TIMER.CANCEL","ERROR.EXCEPTION","ERROR.RESOURCE","ERROR.UNHANDLED_REJECTION"
]);
const FIELDS=new Set(["schema","mode","runId","build","layer","sequence","elapsedMs","eventCode","operationId","phase","outcome","reason","durationMs","currency","amount","before","after","actionCode","resourceClass"]);
const id=(v,prefix)=>typeof v==="string"&&new RegExp("^"+prefix+"-[0-9a-f]{8,32}$").test(v);
const int=v=>Number.isSafeInteger(v)&&v>=0;
const MAX=20000;
export function validate(event){
 if(!event||typeof event!=="object"||Array.isArray(event))return "SHAPE";
 if(Object.keys(event).some(k=>!FIELDS.has(k)))return "UNKNOWN_FIELD";
 if(event.schema!==1||event.mode!=="owner_test"||!id(event.runId,"run")||!id(event.operationId,"op")||
   typeof event.build!=="string"||!/^([0-9a-f]{40}|fixture-[0-9a-f]{8})$/.test(event.build)||
   !LAYERS.has(event.layer)||!int(event.sequence)||!int(event.elapsedMs)||!KNOWN_EVENTS.has(event.eventCode)||
   !PHASES.has(event.phase)||!OUTCOMES.has(event.outcome)||!REASONS.has(event.reason))return "INVALID_FIELD";
 if(event.phase==="START"&&event.outcome!=="PENDING")return "START_NOT_PENDING";
 if(event.phase==="END"&&event.outcome==="PENDING")return "END_PENDING";
 if(event.durationMs!==undefined&&!int(event.durationMs))return "INVALID_DURATION";
 if(event.actionCode!==undefined&&(event.eventCode!=="UI.CLICK"||!["START","CHAT_SEND","LIGHT_OB_REVEAL","DM_TAB","BATTLES_TAB","EVENTS_TAB","CHAT_STICKER","DM_STICKER","UNMAPPED"].includes(event.actionCode)))return "INVALID_ACTION";
 if(event.resourceClass!==undefined&&(!["BOOT.RESOURCE","ERROR.RESOURCE"].includes(event.eventCode)||!["SCRIPT","STYLE","LINK","IMAGE","FONT","FETCH","OTHER"].includes(event.resourceClass)))return "INVALID_RESOURCE";
 const moneyFields=["currency","amount","before","after"].some(k=>Object.hasOwn(event,k));
 if(moneyFields&&(!event.eventCode.startsWith("ECON.")||!["POINTS","REP","INFLUENCE"].includes(event.currency)||
  !int(event.amount)||!int(event.before)||!int(event.after)))return "INVALID_ECON_FIELDS";
 return null;
}
const canonical=o=>JSON.stringify(Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]])));
export function parseTrace(events){
 if(!Array.isArray(events)||events.length>MAX)throw Error("TRACE_LIMIT");
 const accepted=[],rejected=[],seen=new Map(),layers=new Map(),ops=new Map();let run=null,build=null,duplicates=0;
 for(let i=0;i<events.length;i++){
  const e=events[i],err=validate(e);
  if(err){rejected.push({index:i,reason:err});continue;}
  if(run!==null&&(run!==e.runId||build!==e.build)){rejected.push({index:i,reason:"MIXED_RUN_OR_BUILD"});continue;}
  run=e.runId;build=e.build;
  const key=e.layer+":"+e.sequence,fingerprint=canonical(e);
  if(seen.has(key)){if(seen.get(key)===fingerprint)duplicates++;else rejected.push({index:i,reason:"CONFLICTING_SEQUENCE"});continue;}
  seen.set(key,fingerprint);accepted.push(e);
  (layers.get(e.layer)??(layers.set(e.layer,[]),layers.get(e.layer))).push(e);
  (ops.get(e.operationId)??(ops.set(e.operationId,[]),ops.get(e.operationId))).push(e);
 }
 const gaps=[],firstFailures=[];
 for(const [layer,rows] of layers){
  rows.sort((a,b)=>a.sequence-b.sequence);
  for(let i=1;i<rows.length;i++){const prev=rows[i-1],cur=rows[i];if(cur.sequence!==prev.sequence+1)gaps.push({layer,after:prev.sequence,before:cur.sequence,reason:"SEQUENCE_GAP"});if(cur.elapsedMs<prev.elapsedMs)gaps.push({layer,after:prev.sequence,before:cur.sequence,reason:"MONOTONIC_REGRESSION"});}
  const failure=rows.find(e=>["FAIL","DENIED","TIMEOUT"].includes(e.outcome));
  if(failure)firstFailures.push({layer,sequence:failure.sequence,eventCode:failure.eventCode,operationId:failure.operationId,outcome:failure.outcome,reason:failure.reason});
 }
 const operations=[];
 for(const [operationId,rows] of ops){
  const tracks=[];
  for(const layer of new Set(rows.map(r=>r.layer))){
   const local=rows.filter(r=>r.layer===layer).sort((a,b)=>a.sequence-b.sequence);
   const byKind=new Map();
   for(const e of local){const track=byKind.get(e.eventCode)??{pending:0,ends:0,errors:0,last:"UNKNOWN"};if(e.phase==="START")track.pending++;if(e.phase==="END"){track.ends++;if(track.pending>0)track.pending--;else track.errors++;track.last=e.outcome;}byKind.set(e.eventCode,track);}
   tracks.push({layer,steps:[...byKind].map(([eventCode,t])=>({eventCode,closed:t.ends,pending:t.pending,orphanEnds:t.errors,status:t.pending||t.errors?"NO_EVIDENCE":t.ends?t.last:"OBSERVED"}))});
  }
  operations.push({operationId,tracks});
 }
 const observedDomains=[...new Set(accepted.map(e=>e.eventCode.split(".")[0]))];
 return {runId:run,build,counts:{accepted:accepted.length,duplicates,rejected:rejected.length},rejected,gaps,firstFailures,operations,coverage:[...DOMAINS].map(domain=>({domain,status:observedDomains.includes(domain)?"OBSERVED":"NO_EVIDENCE"})),timelineByLayer:Object.fromEntries(layers)};
}
const CI_FAILURES=Object.freeze({
 "page.evaluate: Error: direct win unavailable":"FIXTURE_DIRECT_WIN_UNAVAILABLE",
 "page.evaluate: Error: direct decisive outcome unavailable":"FIXTURE_DIRECT_DECISIVE_UNAVAILABLE"
});
const CI_MARKER=/^(?:[0-9TZ:.+-]+\s+)?(docs|AsyncScene\/Web)\s+(MINI_OB_[A-Z0-9_]+_PASS)$/;
export function parseCi(log,expected=[]){
 if(typeof log!=="string"||log.length>10_000_000)throw Error("LOG_LIMIT");
 const seen=[],failures=[];
 for(const line of log.split(/\r?\n/)){
  const marker=line.match(CI_MARKER);if(marker)seen.push({tree:marker[1],stage:marker[2]});
  const tail=line.replace(/^[0-9TZ:.+-]+\s+/,"");
  if(Object.hasOwn(CI_FAILURES,tail))failures.push({code:CI_FAILURES[tail]});
  else if(/^docs PAGE_ERROR_PHASE |^AsyncScene\/Web PAGE_ERROR_PHASE /.test(tail)&&tail.includes("/v1/me")&&tail.includes("access control checks"))failures.push({code:"RELOAD_ACCESS_CONTROL"});
 }
 return {observed:seen,expected:expected.map(x=>({...x,status:seen.some(s=>s.tree===x.tree&&s.stage===x.stage)?"PASS_EVIDENCE":"NO_EVIDENCE"})),firstFailure:failures[0]??null,failures,limitations:"Markers prove only the stated step; whole-job conclusion is separate."};
}
/* The expected contract is supplied independently by the test, never by an
 event itself. A denied forbidden action can therefore be a successful test. */
export function compareExpected(report,requirements){
 if(!Array.isArray(requirements)||requirements.length>MAX)throw Error("EXPECTATION_LIMIT");
 const assertions=[],matchedNegative=new Set();
 for(const r of requirements){
  if(!LAYERS.has(r.layer)||!KNOWN_EVENTS.has(r.eventCode)||!id(r.operationId,"op")||
     !Number.isSafeInteger(r.occurrence)||r.occurrence<1||!OUTCOMES.has(r.outcome))throw Error("INVALID_EXPECTATION");
  const events=(report.timelineByLayer[r.layer]??[]).filter(e=>e.operationId===r.operationId&&e.eventCode===r.eventCode&&e.phase==="END");
  const actual=events[r.occurrence-1];
  const status=!actual?"NO_EVIDENCE":actual.outcome===r.outcome?"PASS":"FAIL";
  if(status==="PASS"&&["DENIED","FAIL","TIMEOUT"].includes(actual.outcome))matchedNegative.add(r.layer+":"+actual.sequence);
  assertions.push({layer:r.layer,eventCode:r.eventCode,operationId:r.operationId,occurrence:r.occurrence,expected:r.outcome,actual:actual?.outcome??null,status});
 }
 const unexpectedNegatives=[];
 for(const [layer,events] of Object.entries(report.timelineByLayer)){
  for(const e of events){if(["DENIED","FAIL","TIMEOUT"].includes(e.outcome)&&!matchedNegative.has(layer+":"+e.sequence))unexpectedNegatives.push({layer,sequence:e.sequence,eventCode:e.eventCode,outcome:e.outcome,reason:e.reason});}
 }
 return {assertions,unexpectedNegatives};
}
