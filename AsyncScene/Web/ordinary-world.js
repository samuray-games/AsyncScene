// Ordinary local world checkpoint owner. Does not handle signed, tutorial, or security state.
// The two native owners register private closures; no public state/balance setter accepts a payload.
(function(root){
"use strict";
const Game=root.Game=root.Game||{}, owners=Object.create(null);
let bootAttempted=false,bootResult=null,lastSeenRaw=null,checkpoint=null,sessionActive=false;
let validationIssue=null,lastCaptureStatus=null;
const NICK="AsyncScene_direct_default_nickname_v1";
const KEY="AsyncScene_ordinary_world_v1:";
const LIGHT_INTENT="AsyncScene_light_ob_new_identity_v1";
const MAX=2000000;
function clone(v){return JSON.parse(JSON.stringify(v));}
function safeTree(v,depth=0,dmScope=""){
 if(depth>35)return false;
 if(v===null||typeof v==="boolean")return true;
 // Existing ordinary text DMs have no input maxlength. Their exact visible
 // thread text is bounded by the same complete checkpoint envelope, rather
 // than the generic per-string limit. No other record gets this exception.
 if(typeof v==="string")return v.length<=(dmScope==="text"?MAX:10000);
 if(typeof v==="number")return Number.isFinite(v);
 if(!v||typeof v!=="object")return false;
 if(Array.isArray(v))return v.length<=10000&&v.every(x=>safeTree(x,depth+1,dmScope==="thread"?"row":""));
 const keys=Object.keys(v);
 const childScope=k=>depth===0&&k==="state"?"state":
  dmScope==="state"&&k==="ordinaryDmHistory"?"threads":
  dmScope==="threads"?"thread":dmScope==="row"&&k==="text"?"text":"";
 return keys.length<=10000&&keys.every(k=>k!=="__proto__"&&k!=="constructor"&&k!=="prototype"&&safeTree(v[k],depth+1,childScope(k)));
}
function ordinary(){try{return Game.SocialConfig?.read?.()?.reason==="FLAG_OFF"&&Game.__S?.flags?.stage715Demo!==true;}catch(_){return false;}}
function profile(){try{const name=root.localStorage.getItem(NICK);return typeof name==="string"&&name.length>0&&name.length<=128?name:null;}catch(_){return null;}}
// Persist a new identity's tutorial intent before the first nickname write.
// A nickname or old world by itself never grants this intent.
function validUiProfile(value){return ["boomer","genX","millennial","zoomer","alpha"].includes(value);}
function decodeLightIntent(raw){
 if(typeof raw!=="string")return null;
 if(/^[\p{L}\p{N}_-]{1,64}$/u.test(raw))return {name:raw,uiProfile:null};
 try{
  const value=JSON.parse(raw);
  return value&&Object.keys(value).length===2&&typeof value.name==="string"&&/^[\p{L}\p{N}_-]{1,64}$/u.test(value.name)&&validUiProfile(value.uiProfile)?value:null;
 }catch(_){return null;}
}
function existingLocalIdentity(){return ordinary()?profile():null;}
function lightOnboardingFormRequired(){
 if(!ordinary())return false;
 try{return root.localStorage.getItem(NICK)===null&&root.localStorage.getItem(LIGHT_INTENT)===null;}catch(_){return false;}
}
function lightOnboardingIntent(name){
 if(!ordinary()||!name)return "none";
 try{return decodeLightIntent(root.localStorage.getItem(LIGHT_INTENT))?.name===name?"pending":"none";}catch(_){return "unavailable";}
}
function lightOnboardingUiProfile(name){
 if(!ordinary()||!name)return null;
 try{const pending=decodeLightIntent(root.localStorage.getItem(LIGHT_INTENT));return pending?.name===name?pending.uiProfile:null;}catch(_){return null;}
}
function prepareLightOnboardingIdentity(proposedName,uiProfile=null){
 if(!ordinary()||(uiProfile!==null&&!validUiProfile(uiProfile)))return {kind:"unavailable"};
 try{
  const st=root.localStorage,existing=st.getItem(NICK),pendingRaw=st.getItem(LIGHT_INTENT),pending=decodeLightIntent(pendingRaw);
  if(existing!==null)return {kind:"conflict"};
  if(pendingRaw!==null&&!pending)return {kind:"unavailable"};
  const name=pending?pending.name:proposedName;
  if(typeof name!=="string"||!/^[\p{L}\p{N}_-]{1,64}$/u.test(name))return {kind:"unavailable"};
  const needsIntent=pending!==null||st.getItem(KEY+encodeURIComponent(name))===null;
  const intentRaw=pendingRaw!==null?pendingRaw:(uiProfile===null?name:JSON.stringify({name,uiProfile}));
  if(pendingRaw===null&&needsIntent){
   if(st.getItem(NICK)!==null||st.getItem(LIGHT_INTENT)!==null)return {kind:"conflict"};
   st.setItem(LIGHT_INTENT,intentRaw);
   if(st.getItem(LIGHT_INTENT)!==intentRaw)return {kind:"conflict"};
  }
  if(st.getItem(NICK)!==null||(needsIntent&&st.getItem(LIGHT_INTENT)!==intentRaw))return {kind:"conflict"};
  st.setItem(NICK,name);
  return st.getItem(NICK)===name&&(!needsIntent||st.getItem(LIGHT_INTENT)===intentRaw)?{kind:"saved",name}:{kind:"conflict"};
 }catch(_){return {kind:"unavailable"};}
}
function clearLightOnboardingIntent(name){
 try{if(decodeLightIntent(root.localStorage.getItem(LIGHT_INTENT))?.name===name)root.localStorage.removeItem(LIGHT_INTENT);}catch(_){}
}
function register(kind,owner){
 if(!["state","economy"].includes(kind)||owners[kind]||typeof owner?.capture!=="function"||typeof owner?.prepare!=="function")throw Error("ordinary owner registration");
 owners[kind]=Object.freeze({capture:owner.capture,prepare:owner.prepare,diagnose:typeof owner.diagnose==="function"?owner.diagnose:null,initializeLightOnboarding:typeof owner.initializeLightOnboarding==="function"?owner.initializeLightOnboarding:null,advanceLightOnboarding:typeof owner.advanceLightOnboarding==="function"?owner.advanceLightOnboarding:null,completeLightOnboarding:typeof owner.completeLightOnboarding==="function"?owner.completeLightOnboarding:null,confirmLightOnboardingHistory:typeof owner.confirmLightOnboardingHistory==="function"?owner.confirmLightOnboardingHistory:null,closeLightOnboardingScene:typeof owner.closeLightOnboardingScene==="function"?owner.closeLightOnboardingScene:null});
}
function validateEnvelope(record,name){
 validationIssue="envelope";
 if(!record||record.version!==1||record.kind!=="ordinary-world"||record.profile!==name||!Number.isSafeInteger(record.savedAt)||!safeTree(record)||!owners.state||!owners.economy)return null;
 validationIssue="state";const s=owners.state.prepare(record.state,name);if(!s){validationIssue="state:"+(owners.state.diagnose?.()||"unknown");return null;}
 validationIssue="economy";const e=owners.economy.prepare(record.economy);if(!e)return null;
 validationIssue="total";if(!Number.isSafeInteger(record.total)||record.total!==s.total+e.total)return null;
 validationIssue=null;return {state:s,economy:e};
}
function resumeAtBoot(name){
 if(!ordinary())return {kind:"not-ordinary"};
 if(!name||name!==profile())return {kind:"not-eligible"};
 if(bootAttempted)return bootResult;
 bootAttempted=true;
 if(Game.__S?.isStarted===true||Game.__S?.flags?.started===true)return bootResult={kind:"unavailable"};
 try{
  const raw=root.localStorage.getItem(KEY+encodeURIComponent(name));lastSeenRaw=raw;
  if(raw==null)return bootResult={kind:"missing"};
  if(raw.length>MAX)return bootResult={kind:"unavailable"};
  const wrapper=JSON.parse(raw);
  if(wrapper?.version!==1||wrapper.kind!=="ordinary-world-session"||wrapper.profile!==name||typeof wrapper.dirty!=="boolean")return bootResult={kind:"unavailable"};
  checkpoint=wrapper.checkpoint;
  const plan=checkpoint?validateEnvelope(checkpoint,name):null;
  if(wrapper.dirty)return bootResult=plan?{kind:"recovery"}:checkpoint===null?{kind:"new-recovery"}:{kind:"unavailable"};
  if(!plan)return bootResult={kind:"unavailable"};
  // The same validated record is staged by both owners before either applies.
  plan.state.apply();plan.economy.apply();
  if(Game.__S?.progress?.lightOnboarding)clearLightOnboardingIntent(name);
  return bootResult={kind:"ready"};
 }catch(_){return bootResult={kind:"unavailable"};}
}
function writeWrapper(name,next,dirty){
 const key=KEY+encodeURIComponent(name),raw=JSON.stringify({version:1,kind:"ordinary-world-session",profile:name,dirty,checkpoint:next});
 if(raw.length>MAX)return {kind:"unavailable"};
 if(root.localStorage.getItem(key)!==lastSeenRaw)return {kind:"conflict"};
 root.localStorage.setItem(key,raw);lastSeenRaw=raw;checkpoint=next;return {kind:"saved"};
}
function beginSession(name){
 if(sessionActive||!ordinary()||!name||name!==profile()||!["ready","missing"].includes(bootResult?.kind))return {kind:"unavailable"};
 try{const result=writeWrapper(name,checkpoint,true);sessionActive=result.kind==="saved";return result;}catch(_){return {kind:"unavailable"};}
}
function recoverLastConfirmed(){
 // User chooses the existing validated checkpoint, not an arbitrary import.
 const name=profile();
 if(!ordinary()||bootResult?.kind!=="recovery"||!name||!validateEnvelope(checkpoint,name))return {kind:"unavailable"};
 try{return writeWrapper(name,checkpoint,false);}catch(_){return {kind:"unavailable"};}
}
function startEmptyInterruptedWorld(){
 const name=profile();if(!ordinary()||bootResult?.kind!=="new-recovery"||checkpoint!==null||!name)return {kind:"unavailable"};
 try{const key=KEY+encodeURIComponent(name);if(root.localStorage.getItem(key)!==lastSeenRaw)return {kind:"conflict"};
  // Only remove an empty interrupted-session marker after the player's explicit choice.
  root.localStorage.removeItem(key);return {kind:"saved"};
 }catch(_){return {kind:"unavailable"};}
}
function captureInternal(closing=false){
 const S=Game.__S,name=profile();
 if(!ordinary()||!name||S?.me?.name!==name||(!(S.flags?.started===true)&&S.isStarted!==true)||!sessionActive||!["ready","missing"].includes(bootResult?.kind))return {kind:"unavailable"};
 try{
  // Do not convert an interrupted first tutorial into an apparently old world.
  const intent=lightOnboardingIntent(name);if(intent==="unavailable"||(intent==="pending"&&!S.progress?.lightOnboarding))return {kind:"pending"};
  const state=owners.state.capture(name),economy=owners.economy.capture();
  if(!state||!economy)return {kind:"pending"};
  const record={version:1,kind:"ordinary-world",profile:name,savedAt:Date.now(),total:Game._ConflictEconomy.sumPointsSnapshot().total,state,economy};
  if(!validateEnvelope(record,name))return {kind:"unavailable",reason:validationIssue};
  return writeWrapper(name,record,!closing);
 }catch(_){return {kind:"unavailable"};}
}
function captureConfirmed(closing=false){lastCaptureStatus=captureInternal(closing);if(lastCaptureStatus?.kind==="saved"&&!closing){try{Game.MiniOnboarding?.afterSaved?.();}catch(_){}}return lastCaptureStatus;}
function closeSession(){return captureConfirmed(true);}
// Tutorial presentation only. The confirmed world owns the scope; these
// receipts do not update the checkpoint, economy, or canonical history.
function miniGuideScope(){
 const S=Game.__S,name=profile(),live=S?.progress?.lightOnboarding,saved=checkpoint?.state?.progress?.lightOnboarding;
 if(!ordinary()||!sessionActive||!name||S?.me?.name!==name||live?.sceneClosed!==true||
    saved?.sceneClosed!==true||typeof live.battleId!=="string"||!live.battleId||
    saved.battleId!==live.battleId||saved.reminderAt!==live.reminderAt||!Number.isSafeInteger(saved.reminderAt))return null;
 try{
  if(root.localStorage.getItem(KEY+encodeURIComponent(name))!==lastSeenRaw)return null;
  return "AsyncScene_mini_ob_guide_v1:"+encodeURIComponent(name)+":"+encodeURIComponent(live.battleId)+":"+saved.reminderAt;
 }catch(_){return null;}
}
function miniSavedLessons(){if(!miniGuideScope())return null;try{return clone(checkpoint.state.progress.miniOnboarding)||null;}catch(_){return null;}}
 // This presentation reads only positive, specifically identified direct-battle
 // transfers in the same confirmed checkpoint. No arithmetic for unknown/zero
 // operations or crowd, no wallet delta, no changes to economy or history.
 function miniSavedFirstBattleCrowdMoney(){
  if(!miniGuideScope())return null;
  try{
   const state=checkpoint.state,econ=checkpoint.economy,record=state.progress.miniOnboarding;
   if(!Game.MiniOnboarding?.validRecord?.(record)||record.version!==2)return null;
   const proof=record.firstBattleProof,b=state.battles.find(x=>x.id===proof.battleId),op=state.players[proof.opponentId];
   if(!b||!op||op.npc!==true||op.role!=="crowd"||b.opponentId!==proof.opponentId||
      b.opponentId===Game.LightOnboardingState?.ID||b.finished!==true||b.resolved!==true||b.status!=="finished"||
      b.result!==proof.result||!["win","lose"].includes(b.result)||b.localDraftMode!=="two-role-v1"||
      b.localDraftExchange?.verdict!=="draw"||b.wasDraw!==true||typeof b.fromThem!=="boolean")return null;
   const crowd=b.crowd;
   if(!crowd||crowd.ordinaryLocalBallot!==true||crowd.decided!==true||
      !Number.isInteger(crowd.votesA)||!Number.isInteger(crowd.votesB)||crowd.votesA+crowd.votesB!==7||
      !crowd.voters||Object.keys(crowd.voters).length!==7||Object.hasOwn(crowd.voters,"me")||Object.hasOwn(crowd.voters,op.id)||
      !Array.isArray(crowd.votersIds))return null;
   const ballots=Object.entries(crowd.voters);
   if(ballots.some(([id,side])=>!crowd.votersIds.includes(id)||state.players[id]?.npc!==true||state.players[id]?.role!=="crowd"||!["a","b"].includes(side))||
      ballots.filter(([,side])=>side==="a").length!==crowd.votesA||ballots.filter(([,side])=>side==="b").length!==crowd.votesB||
      (b.result==="win")!==(b.fromThem?crowd.votesB>crowd.votesA:crowd.votesA>crowd.votesB))return null;
   const indices=econ.byBattle?.[b.id];
   if(!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length)return null;
   const rows=indices.map(i=>Number.isInteger(i)&&i>=0?econ.journal[i]:null);
   if(rows.some(r=>!r||r.battleId!==b.id||r.meta?.battleId!=null&&r.meta.battleId!==b.id))return null;
   const point=r=>r.kind!=="debug"&&(r.currency==null||r.currency==="points")&&Number.isSafeInteger(r.amount)&&r.amount>0&&r.sourceId!==r.targetId;
   const own=r=>r.sourceId==="me"||r.targetId==="me";
   const from=b.result==="win"?op.id:"me",to=b.result==="win"?"me":op.id;
   const result=rows.filter(r=>r.reason==="battle_win_take"&&own(r)),penalty=rows.filter(r=>r.reason==="crowd_vote_loser_penalty"&&own(r));
   if(result.length!==1||!point(result[0])||result[0].sourceId!==from||result[0].targetId!==to||
      penalty.length!==1||!point(penalty[0])||penalty[0].sourceId!==from||penalty[0].targetId!==to)return null;
   const entries=rows.filter(r=>["battle_entry","battle_entry_rich"].includes(r.reason)&&own(r));
   if(b.fromThem?entries.length!==0:entries.length!==1||!point(entries[0])||entries[0].sourceId!=="me"||entries[0].targetId!=="sink")return null;
   if(rows.some(r=>r.reason==="crowd_vote_cost"&&own(r)))return null;
   const remainder=rows.filter(r=>["crowd_vote_remainder_win","crowd_vote_remainder_split_attacker","crowd_vote_remainder_split_defender"].includes(r.reason)&&own(r));
   const attackerWon=b.fromThem?b.result==="lose":b.result==="win";
   if(remainder.length>1||remainder.some(r=>!point(r)||r.sourceId!=="crowd:"+b.id||r.targetId!=="me"||
     (attackerWon?(b.fromThem||r.reason!=="crowd_vote_remainder_win"):
      r.reason!==(b.fromThem?"crowd_vote_remainder_split_defender":"crowd_vote_remainder_split_attacker"))))return null;
   return {entry:b.fromThem?null:entries[0].amount,resultAmount:result[0].amount,penaltyAmount:penalty[0].amount,remainderAmount:remainder.length?remainder[0].amount:null};
  }catch(_){return null;}
 }
 function miniSavedFirstBattleMoney(){
  if(!miniGuideScope())return null;
  try{
   const state=checkpoint.state,econ=checkpoint.economy,record=state.progress.miniOnboarding;
   if(!Game.MiniOnboarding?.validRecord?.(record)||record.version!==2)return null;
   const proof=record.firstBattleProof,b=state.battles.find(x=>x.id===proof.battleId);
   const op=state.players[proof.opponentId];
   if(!b||!op||op.npc!==true||op.role!=="crowd"||b.opponentId!==proof.opponentId||
      b.opponentId===Game.LightOnboardingState?.ID||b.finished!==true||b.resolved!==true||b.status!=="finished"||
      b.result!==proof.result||!["win","lose"].includes(b.result)||b.localDraftMode!=="two-role-v1"||
      b.localDraftExchange?.verdict!==b.result||b.wasDraw===true||typeof b.fromThem!=="boolean")return null;
   const indices=econ.byBattle?.[b.id];
   if(!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length)return null;
   const rows=indices.map(i=>Number.isInteger(i)&&i>=0?econ.journal[i]:null);
   if(rows.some(r=>!r||r.battleId!==b.id||r.meta?.battleId!=null&&r.meta.battleId!==b.id))return null;
   const specific=rows.filter(r=>r.reason==="battle_win_take"&&(r.sourceId==="me"||r.targetId==="me"));
   const point=r=>r.kind!=="debug"&&(r.currency==null||r.currency==="points")&&
      Number.isSafeInteger(r.amount)&&r.amount>0&&r.sourceId!==r.targetId;
   const result=specific[0],from=b.result==="win"?op.id:"me",to=b.result==="win"?"me":op.id;
   if(specific.length!==1||!point(result)||result.sourceId!==from||result.targetId!==to)return null;
   const entries=rows.filter(r=>["battle_entry","battle_entry_rich"].includes(r.reason)&&(r.sourceId==="me"||r.targetId==="me"));
   if(b.fromThem?entries.length!==0:entries.length!==1||!point(entries[0])||entries[0].sourceId!=="me"||entries[0].targetId!=="sink")return null;
   return {entry:b.fromThem?null:entries[0].amount,resultAmount:result.amount};
  }catch(_){return null;}
 }
function beginLightOnboarding(){
 if(!ordinary()||!sessionActive||bootResult?.kind!=="missing"||checkpoint!==null)return {kind:"unavailable"};
 const rollback=owners.state.initializeLightOnboarding?.();
 if(typeof rollback!=="function")return {kind:"unavailable"};
 const result=captureConfirmed();
 if(result.kind!=="saved")rollback();else clearLightOnboardingIntent(profile());
 return result;
}
function advanceLightOnboarding(event,value){
 if(!ordinary()||!sessionActive)return {kind:"unavailable"};
 const rollback=owners.state.advanceLightOnboarding?.(event,value);
 if(typeof rollback!=="function")return {kind:"unavailable"};
 const result=captureConfirmed();
 if(result.kind!=="saved")rollback();
 return result;
}
function lightOnboardingSettleStatus(){
 if(!ordinary()||!sessionActive||!checkpoint)return "not_ready";
 const S=Game.__S,name=profile(),live=S?.progress?.lightOnboarding,stored=checkpoint.state?.progress?.lightOnboarding;
 if(!name||live?.phase!=="choosing"||stored?.phase!=="choosing"||
    !Number.isInteger(live.attack)||!Number.isInteger(live.defense)||
    live.attack!==stored.attack||live.defense!==stored.defense)return "not_ready";
 try{return root.localStorage.getItem(KEY+encodeURIComponent(name))===lastSeenRaw?"ready":"checkpoint_conflict";}catch(_){return "checkpoint_unavailable";}
}
function lightOnboardingCanSettle(){return lightOnboardingSettleStatus()==="ready";}
function completeLightOnboarding(battleId){
 if(!ordinary()||!sessionActive)return {kind:"unavailable"};
 const rollback=owners.state.completeLightOnboarding?.(battleId);
 if(typeof rollback!=="function")return {kind:"unavailable"};
 const result=captureConfirmed();
 if(result.kind!=="saved")rollback();
 return result;
}
function repairLightOnboardingHistory(){
 const S=Game.__S,name=profile(),live=S?.progress?.lightOnboarding,stored=checkpoint?.state?.progress?.lightOnboarding;
 if(!ordinary()||!sessionActive||!name||live?.phase!=="done"||stored?.phase!=="done")return {kind:"unavailable"};
 // Only reconstruct from the same, accepted saved world; no settlement here.
 try{
  if(root.localStorage.getItem(KEY+encodeURIComponent(name))!==lastSeenRaw||JSON.stringify(live)!==JSON.stringify(stored))return {kind:"conflict"};
  if(live.historyVerified===true)return {kind:"saved"};
  const expected=Game.LightOnboardingState?.historyRow(stored),archive=Game.OrdinaryHistory?.forState?.(S);
  if(!expected||!archive)return {kind:"unavailable"};
  const card={id:expected.id,opponentId:Game.LightOnboardingState.ID,result:"win",finished:true,resolved:true,
    localDraftExchange:{verdict:"win",authoredText:false,sequence:expected.lines}};
  const projected=archive.capture({kind:"ordinary-card-history",cards:[card]},id=>id===Game.LightOnboardingState.ID?expected.npcName:null);
  if(!["saved-history","unchanged"].includes(projected?.kind))return {kind:projected?.kind||"unavailable"};
  const rows=archive.read()?.rows?.filter(row=>row.id===expected.id);
  if(rows?.length!==1||JSON.stringify(rows[0])!==JSON.stringify(expected))return {kind:"conflict"};
  const rollback=owners.state.confirmLightOnboardingHistory?.();
  if(typeof rollback!=="function")return {kind:"unavailable"};
  const result=captureConfirmed();
  if(result.kind!=="saved")rollback();
  return result;
 }catch(_){return {kind:"unavailable"};}
}
function closeLightOnboardingScene(){
 if(!ordinary()||!sessionActive)return {kind:"unavailable"};
 const rollback=owners.state.closeLightOnboardingScene?.();
 if(typeof rollback!=="function")return {kind:"unavailable"};
 const result=captureConfirmed();
 if(result.kind!=="saved")rollback();
 return result;
}
Game.OrdinaryWorld=Object.freeze({register,resumeAtBoot,beginSession,miniGuideScope,miniSavedLessons,miniSavedFirstBattleMoney,miniSavedFirstBattleCrowdMoney,captureConfirmed:()=>captureConfirmed(false),captureStatus:()=>lastCaptureStatus?{...lastCaptureStatus}:null,recoverLastConfirmed,startEmptyInterruptedWorld,prepareLightOnboardingIdentity,lightOnboardingIntent,existingLocalIdentity,lightOnboardingFormRequired,lightOnboardingUiProfile,validUiProfile,beginLightOnboarding,advanceLightOnboarding,lightOnboardingCanSettle,lightOnboardingSettleStatus,completeLightOnboarding,repairLightOnboardingHistory,closeLightOnboardingScene});
if(typeof root.addEventListener==="function"){
 root.addEventListener("pagehide",event=>{if(sessionActive)return event.persisted===true?captureConfirmed(false):closeSession();});
 root.addEventListener("pageshow",event=>{if(event.persisted!==true||!sessionActive)return;
  try{const name=profile();if(!name||root.localStorage.getItem(KEY+encodeURIComponent(name))!==lastSeenRaw)root.location.reload();}
  catch(_){root.location.reload();}
 });
}
})(window);
