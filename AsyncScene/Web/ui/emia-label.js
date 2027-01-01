/* Presentation only. Keep native points keys, amounts and settlement untouched. */
(function(root){
 "use strict";
 function unit(value,grammaticalCase="nominative"){
  if(!Number.isSafeInteger(value)||!["nominative","accusative"].includes(grammaticalCase))return null;
  const n=Math.abs(value),last=n%10,lastTwo=n%100;
  if(lastTwo>=11&&lastTwo<=14)return "емий";
  if(last===1)return grammaticalCase==="accusative"?"емию":"емия";
  if(last>=2&&last<=4)return "емии";
  return "емий";
 }
 function format(value,grammaticalCase="nominative"){
  const word=unit(value,grammaticalCase);
  return word===null?null:String(value)+" "+word;
 }
 const api=Object.freeze({name:"емия",symbol:"Ⓔ",unit,format});
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root?.Game)root.Game.MoneyLabel=api;
})(typeof window!=="undefined"?window:null);
