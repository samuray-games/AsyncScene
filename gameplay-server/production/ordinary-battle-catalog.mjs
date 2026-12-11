// Prepared reuse of the existing lines, not the NPC simulation.
const attacks = ['N','P','T'], defenses = ['S','C','G'];
export function buildOrdinaryBattleCatalog(playerLine) {
  if (typeof playerLine !== 'function') throw new TypeError('Existing player-line source required');
  const offers = [];
  for (const side of ['A','B']) {
    for (const [channel, types] of [['attack',attacks],['defense',defenses]]) {
      for (const [index,type] of types.entries()) {
        const text=playerLine(channel,index,side==='B');
        if (typeof text!=='string' || !text.trim()) throw new Error('Existing line missing');
        offers.push({side,channel,offerId:channel+'_'+type,text});
      }
    }
  }
  return {catalogVersion:'ordinary-chat-existing-lines-v1',offers};
}
