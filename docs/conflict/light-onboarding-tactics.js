/* Training opponent strategy only; final result belongs to the existing resolver. */
(function(root){
  "use strict";
  const validIndex = value => Number.isInteger(value) && value >= 0 && value < 3;
  // This tutorial is a yellow-vs-yellow opening round. Do not change any
  // later opponent's strategy, rank, reward, or settlement.
  function chooseReply(draft, attack, defense, ranks) {
    if (!validIndex(attack) || !validIndex(defense) ||
        ranks?.me !== "y" || ranks?.npc !== "y" ||
        typeof draft?.judgeCanonical !== "function") return null;
    for (let npcAttack=0; npcAttack<3; npcAttack++) {
      for (let npcDefense=0; npcDefense<3; npcDefense++) {
        const result = draft.judgeCanonical(attack, defense, npcAttack, npcDefense, ranks);
        if (result?.verdict === "win" && result.rulesVersion === "tactical_v1") {
          return Object.freeze({attack:npcAttack, defense:npcDefense});
        }
      }
    }
    return null;
  }
  const api = Object.freeze({chooseReply});
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root?.Game) root.Game.LightOnboardingTactics = api;
})(typeof window !== "undefined" ? window : null);
