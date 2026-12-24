// Candidate contract for a fictional ordinary-world slice. No storage or game wiring.
const VERSION = 1;
const copy = value => JSON.parse(JSON.stringify(value));
const results = new Set(["win","lose","draw"]);
const requireFact = (value,what) => { if (!value) throw new TypeError(what); };
const unique = (rows,what) => requireFact(new Set(rows.map(row=>row.id)).size===rows.length,what);
const count = (value,what) => { requireFact(Number.isSafeInteger(value)&&value>=0,what); return value; };
function localName(value){requireFact(typeof value==="string"&&value.length>0,"fixture name");return value;}
function projectWorld(state){
 requireFact(state?.me?.id==="me","ordinary fixture player");
 const me={id:"me",name:localName(state.me.name),points:count(state.me.points,"points"),wins:count(state.me.wins,"wins"),influence:count(state.me.influence,"influence"),winsSinceInfluence:count(state.me.winsSinceInfluence??0,"winsSinceInfluence")};
 const residents=Object.values(state.players||{}).map(p=>{
  requireFact(p?.npc===true&&p.role==="crowd"&&typeof p.id==="string","ordinary NPC fixture");
  return {id:p.id,name:localName(p.name),npc:true,role:"crowd",influence:count(p.influence,"NPC influence"),points:count(p.points,"NPC points")};
 });
 unique(residents,"duplicate NPC");
 const ids=new Set(residents.map(p=>p.id));
 const chat=(state.chat||[]).map(m=>{
  requireFact(typeof m.id==="string"&&typeof m.text==="string"&&(m.speakerId==="me"||ids.has(m.speakerId)),"ordinary fixture message");
  requireFact(m.sourceTag==="ambient_npc_chat"||m.sourceTag==="local_draft_invite"||m.sourceTag==="player_chat","ordinary fixture source");
  return {id:m.id,speakerId:m.speakerId,name:localName(m.name),text:m.text,t:String(m.t??""),sourceTag:m.sourceTag};
 });
 unique(chat,"duplicate message");
 const battles=(state.battles||[]).map(b=>{
  requireFact(typeof b.id==="string"&&ids.has(b.opponentId)&&typeof b.fromThem==="boolean"&&b.localDraftMode==="two-role-v1"&&b.resolved===true&&b.finished===true&&b.status==="finished","finished ordinary NPC fixture");
  const x=b.localDraftExchange;
  requireFact(x&&results.has(b.result)&&x.verdict===b.result&&Array.isArray(x.sequence)&&x.sequence.length===4,"completed result");
  const anchor=b.localChatAnchor;
  requireFact(anchor&&anchor.targetId===b.opponentId&&typeof anchor.messageId==="string","ordinary chat anchor");
  const sequence=x.sequence.map(row=>{requireFact(Array.isArray(row)&&row.length===3&&row.every(v=>typeof v==="string"),"ordinary line");return row.slice();});
  const exchange={verdict:x.verdict,ours:x.ours===true,theirs:x.theirs===true,sequence,
   attack:x.attack,defense:x.defense,npcAttack:x.npcAttack,npcDefense:x.npcDefense,
   attackWhy:String(x.attackWhy??""),defenseWhy:String(x.defenseWhy??""),alternative:String(x.alternative??""),scene:String(x.scene??"")};
  if(x.actorRanks&&typeof x.actorRanks==="object")exchange.actorRanks={me:x.actorRanks.me,npc:x.actorRanks.npc};
  const record={id:b.id,opponentId:b.opponentId,fromThem:b.fromThem,localDraftMode:"two-role-v1",status:"finished",finished:true,resolved:true,result:b.result,localDraftExchange:exchange,localChatAnchor:{messageId:anchor.messageId,targetId:anchor.targetId}};
  // Preserve the already recorded ordinary closure metadata, rather than invoking the game engine on load.
  if(typeof b.resultLine==="string")record.resultLine=b.resultLine;
  if(Number.isFinite(b.updatedAt))record.updatedAt=b.updatedAt;
  if(b._economyOutcomeApplied===b.result)record._economyOutcomeApplied=b._economyOutcomeApplied;
  return record;
 });
 unique(battles,"duplicate battle");
 return {me,rep:count(state.rep??0,"rep"),players:Object.fromEntries(residents.map(p=>[p.id,p])),chat,battles};
}
export function encodeOrdinaryFixture(state){
 return JSON.stringify({version:VERSION,kind:"ordinary-npc-fixture",world:projectWorld(state)});
}
export function decodeOrdinaryFixture(text){
 const doc=JSON.parse(text);
 requireFact(doc?.version===VERSION&&doc.kind==="ordinary-npc-fixture","unsupported fixture snapshot");
 return copy(projectWorld(doc.world));
}
// Caller supplies the test store; a single key replacement is the only write.
// Never call the real game, storage APIs, or economy settlement during restore.
export function writeOrdinaryFixture(store,key,state){
 const snapshot=encodeOrdinaryFixture(state);
 store.setItem(key,snapshot);
 return snapshot;
}
export function readOrdinaryFixture(store,key){
 const snapshot=store.getItem(key);
 if(snapshot==null)return null;
 return decodeOrdinaryFixture(snapshot);
}

// Fixture lifecycle: "resume" never writes, and explicit new game is separate.
// Unknown/malformed data stays available for diagnosis rather than being overwritten.
export function resumeOrdinaryFixture(store,key){
 try{
  const state=readOrdinaryFixture(store,key);
  return state===null?{kind:"missing"}:{kind:"ready",state};
 }catch(_){
  return {kind:"unavailable"};
 }
}
export function startNewOrdinaryFixture(store,key,initialWorld){
 const snapshot=projectWorld(initialWorld);
 requireFact(snapshot.battles.length===0&&snapshot.chat.length===0,"new fixture must start with empty history");
 return writeOrdinaryFixture(store,key,snapshot);
}
