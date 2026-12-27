// Fixed source: existing RU ordinary crowd battle pools in local npcs.js.
// Recipient is explicit in the private NPC contact; no personal text input or
// public @mention is needed. Only the prior verified recognized outcome block.
const lead=['раунд','спор','ход','ответ'];
const lines=Object.freeze({
 victory:Object.freeze(['зал поднялся','площадь ожила']),
 defeat:Object.freeze(['народ притих','шум упал']),
 neutral:Object.freeze(['народ ждет','зал гудит'])
});
export function ordinaryPrivateNpcReactionPhrase(block,influence,sample){
 if(!Object.hasOwn(lines,block)||typeof influence!=='number'||!Number.isFinite(influence)||
    typeof sample!=='number'||!Number.isFinite(sample)||sample<0||sample>=1)return null;
 const intensity=influence>=12?3:influence>=8?2:influence>=4?1:0;
 return lead[intensity]+': '+lines[block][Math.floor(sample*2)];
}
