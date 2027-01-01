// Extracted normal game arithmetic, local draft only, no world persistence or routes.
// From exact main conflict-economy.js percentileSorted/getNpcSoftCapP90 and tax arithmetic.
export function percentileSorted(arr,q){
  if(!arr.length)return 0;
  const idx=Math.min(arr.length-1,Math.max(0,Math.floor(((q/100)*(arr.length-1)))));
  return arr[idx]|0;
}
export function npcSoftCapP90(values,fallback){
  const pts=[...values];if(!pts.length)return fallback;
  pts.sort((a,b)=>a-b);
  const p90=percentileSorted(pts,90);
  return Number.isFinite(p90)?(p90|0):fallback;
}
export function npcTaxAmount(before,softCapNpc,rate){
  if(before<=softCapNpc)return 0;
  const overCap=Math.max(0,(before|0)-(softCapNpc|0));
  const rawTax=Math.floor(overCap*rate);
  return Math.min(Math.max(1,rawTax),(before|0));
}
