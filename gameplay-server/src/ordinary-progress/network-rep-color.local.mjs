// Owner-approved ordinary network REP rule, 25 Dec 2026.
// Local draft only: combat resolver and all money/REP award amounts unchanged.
import battle from './shared_ordinary_battle_calc.mjs';

export function averageSelectionPower(selection){
  const {attackColor,defenseColor}=selection;
  return (battle.TONE_POWER[attackColor]+battle.TONE_POWER[defenseColor])/2;
}
export function networkRepToneDelta(winnerSelection,loserSelection){
  return averageSelectionPower(winnerSelection)-averageSelectionPower(loserSelection);
}
