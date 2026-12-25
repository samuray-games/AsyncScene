import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import fs from "node:fs";
import {ordinaryCharacterJudgeIds,ordinaryNpcStyleChoice} from "../src/ordinary-progress/ordinary-npc-style-judges.local.mjs";
const roots=["docs","AsyncScene/Web"];
const choices=["N","P","T"].flatMap(attackType=>["S","C","G"].map(defenseType=>({attackType,defenseType})));
function init(file){
  const ctx={Game:{__S:{players:{}},Data:{}},setTimeout:()=>0,console};
  ctx.window=ctx;vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file,"utf8"),ctx,{filename:String(file)});
  ctx.Game.NPC.seedPlayers(ctx.Game.__S);
  return ctx.Game;
}
for(const root of roots){
  const candidate=new URL("../../"+root+"/npcs.js",import.meta.url);
  const current=init(candidate),players=current.__S.players;
  test(root+" existing Rin becomes seventh characterized judge",()=>{
    assert.equal(ordinaryCharacterJudgeIds.length,7);assert.equal(new Set(ordinaryCharacterJudgeIds).size,7);
    assert.ok(ordinaryCharacterJudgeIds.every(id=>players[id]?.role==="crowd"));
    assert.equal(players.npc_rin.name,"Рин");
    assert.equal(ordinaryNpcStyleChoice(players.npc_rin,{attackType:"N",defenseType:"C"},{attackType:"T",defenseType:"S"}),"A");
    assert.equal(ordinaryNpcStyleChoice(players.npc_meme,{attackType:"N",defenseType:"C"},{attackType:"T",defenseType:"S"}),"B");
  });
  test(root+" all 81 move pairs: seven named profiles match server",()=>{
    for(const npc of Object.values(players)){
      for(const a of choices)for(const b of choices){
        const got=current.NPC.ordinaryStyleJudgeSide(npc,a,b);
        const backend=ordinaryNpcStyleChoice(npc,a,b);
        assert.equal(backend,got?.toUpperCase()??null,npc.id);
      }
    }
  });
  test(root+" every two ordinary crowd opponents leave seven actual ordinary third-party judges",()=>{
    const ordinary=Object.values(players).filter(p=>p.role==="crowd");
    assert.equal(ordinary.length,9);
    for(let i=0;i<ordinary.length;i++)for(let j=i+1;j<ordinary.length;j++){
      const a=ordinary[i],b=ordinary[j];
      const eligible=current.NPC.getVotingPool({attackerId:a.id,defenderId:b.id}).filter(p=>p.role==="crowd");
      assert.equal(eligible.length,7);assert.equal(new Set(eligible.map(p=>p.id)).size,7);
      assert.ok(eligible.every(p=>p.id!==a.id&&p.id!==b.id));
    }
  });
  test(root+" no fake voters, ties/invalid moves retain existing fallback",()=>{
    assert.equal(ordinaryNpcStyleChoice({...players.npc_rin,npc:false},choices[0],choices[8]),null);
    assert.equal(ordinaryNpcStyleChoice(players.npc_toxic,choices[0],choices[8]),null);
    assert.equal(ordinaryNpcStyleChoice(players.npc_rin,choices[0],choices[0]),null);
    assert.equal(ordinaryNpcStyleChoice(players.npc_rin,{attackType:"?"},choices[0]),null);
    assert.equal(ordinaryNpcStyleChoice(players.npc_yuna,choices[0],choices[8]),null);
  });
}
