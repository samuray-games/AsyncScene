import fs from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";
const tree=process.env.POLEMIA_TEST_TREE||"docs";
assert.ok(["docs","AsyncScene/Web"].includes(tree));
const files=["data.js","npcs.js","conflict/local-draft-duel.js","conflict/conflict-core.js","conflict/conflict-economy.js","conflict/conflict-api.js","events.js"];
function fresh(voters){
 let time=1700000000000,prng=17;
 class Clock extends Date{static now(){return time;}}
 const math=Object.create(Math);math.random=()=>((prng=(prng*1664525+1013904223)>>>0)/4294967296);
 const players={};
 for(const id of ["npc_a","npc_b",...Array.from({length:voters},(_,i)=>"npc_c"+i)])players[id]={id,name:id,npc:true,role:"crowd",influence:3,points:10};
 const state={me:{id:"me",name:"Сосед",points:10,influence:3,rep:1},players,events:[],battles:[],flags:{started:true},isStarted:true};
 const lines=[];const Game={__S:state,UI:{pushSystem:t=>lines.push(t),requestRenderAll(){}}};
 const win={Game,Date:Clock,Math:math,console:{warn(){},log(){},error(){}},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},URLSearchParams};win.window=win;
 const context=vm.createContext(win);
 for(const f of files)vm.runInContext(fs.readFileSync(new URL("../"+tree+"/"+f,import.meta.url),"utf8"),context,{filename:f});
 // Deliberately constrain only this disposable fixture after native NPC seeding.
 // No live player, profile, or production roster is touched.
 for(const id of Object.keys(state.players))if(id!=="npc_a"&&id!=="npc_b"&&!/^npc_c\d+$/.test(id))delete state.players[id];
 const e=Game.Events.makeNpcEvent("npc_a","npc_b");assert.ok(e);Game.Events.addEvent(e);
 return {Game,state,e,lines,advance(ms){time+=ms;},now:()=>time};
}
test("ordinary NPC event retains native cap voting with real ordinary bystanders",()=>{
 const {Game,state,e,lines,advance,now}=fresh(14);
 for(let i=0;i<180&&e.state==="open";i++){advance(1000);Game.Events.tick();}
 assert.equal(e.state,"resolved");assert.equal(e.resolved,true);
 const votes=Object.entries(e.crowd.voters);assert.equal(votes.length,10);
 assert.ok(votes.every(([id,side])=>/^npc_c\d+$/.test(id)&&state.players[id]?.role==="crowd"&&["a","b"].includes(side)));
 const a=votes.filter(v=>v[1]==="a").length,b=votes.length-a;
 assert.equal(e.crowd.winner,a>b?"a":b>a?"b":null);assert.equal(lines.length,2);
 console.log(JSON.stringify({ordinaryVotes:votes.length,a,b,winner:e.crowd.winner,elapsed:now()-e.createdAt}));
});
test("standalone ordinary NPC event without votes or bystanders ends neutral at its deadline",()=>{
 const {Game,state,e,lines,advance}=fresh(0);
 advance(9000);Game.Events.tick();assert.equal(e.state,"open");
 advance(1000);Game.Events.tick();assert.equal(e.state,"resolved");assert.equal(e.resolveAt,e.endsAt);
 assert.equal(e.crowd.winner,null);assert.deepEqual(Object.keys(e.crowd.voters||{}),[]);
 assert.equal(state.players.npc_a.points,10);assert.equal(state.players.npc_b.points,10);assert.equal(state.me.points,10);
 assert.equal(lines.length,2);const stable=JSON.stringify(e);advance(1000);Game.Events.tick();
 assert.equal(JSON.stringify(e),stable);assert.equal(lines.length,2);
 console.log(JSON.stringify({deadlineMs:e.resolveAt-e.createdAt,votes:0,winner:null,pointsUnchanged:true}));
});
