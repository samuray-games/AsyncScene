// Existing personal-win progression arithmetic from exact main 8c1af84e
// conflict-economy.js, isolated fictional draft. No new reward table.
const WIN_PROGRESS_REP_TABLE=Object.freeze({10:2,20:1,30:1,40:1,50:0});
export function getWinProgressThreshold(winsCount){
  const wins=Number.isFinite(winsCount)?(winsCount|0):0;
  if(wins<10)return null;
  const threshold=Math.floor(wins/10)*10;
  return threshold>=10?threshold:null;
}
export function getRepRewardForWinThreshold(threshold){
  const key=Number.isFinite(threshold)?(threshold|0):0;
  if(!key)return 0;
  return Number.isFinite(WIN_PROGRESS_REP_TABLE[key])?(WIN_PROGRESS_REP_TABLE[key]|0):0;
}
