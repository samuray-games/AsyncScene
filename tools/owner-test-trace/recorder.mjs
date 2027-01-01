import {validate} from "./trace-parser.mjs";
/* Explicit owner-test only, in-memory and bounded; no transport or global hooks. */
export function createRecorder({mode,runId,build,now,maxEvents=20000}){
 if(mode!=="owner_test")throw Error("RECORDER_DISABLED");
 if(typeof now!=="function"||!Number.isSafeInteger(maxEvents)||maxEvents<1||maxEvents>20000)throw Error("RECORDER_CONFIG");
 let operationCounter=0,dropped=0,rejected=0;const rows=[],sequences=new Map(),lastTime=new Map();
 function newOperation(){if(operationCounter>=0xffffffff)throw Error("OP_LIMIT");return "op-"+(++operationCounter).toString(16).padStart(8,"0");}
 function record(layer,eventCode,operationId,{phase,outcome,reason="NONE",durationMs,currency,amount,before,after,actionCode,resourceClass}){
  try{
   const elapsedMs=Math.max(0,Math.floor(now()));
   if(!Number.isSafeInteger(elapsedMs)||elapsedMs<(lastTime.get(layer)??0)){rejected++;return false;}
   const sequence=(sequences.get(layer)??0)+1;
   const row={schema:1,mode,runId,build,layer,sequence,elapsedMs,eventCode,operationId,phase,outcome,reason};
   if(durationMs!==undefined)row.durationMs=durationMs;
   if(actionCode!==undefined)row.actionCode=actionCode;
   if(resourceClass!==undefined)row.resourceClass=resourceClass;
   if(currency!==undefined){row.currency=currency;row.amount=amount;row.before=before;row.after=after;}
   if(validate(row)){rejected++;return false;}
   sequences.set(layer,sequence);lastTime.set(layer,elapsedMs);
   if(rows.length>=maxEvents){dropped++;return false;}
   rows.push(Object.freeze(row));return true;
  }catch(_){rejected++;return false;}
 }
 return Object.freeze({newOperation,record,snapshot(){return {schema:1,mode,runId,build,dropped,rejected,events:rows.map(x=>({...x}))};}});
}
