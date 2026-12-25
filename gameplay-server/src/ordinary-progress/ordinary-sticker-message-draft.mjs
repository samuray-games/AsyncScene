// Approved catalogue IDs, no imported media, URLs or arbitrary attachments.
// Distinct content type on the existing ordinary message ID/ordering owner.
import {validateClientOperationId} from '../../../messaging-server/src/message-contract.mjs';
export function isOrdinaryStickerId(id){
 return typeof id==='string'&&/^046-00(?:0[1-9]|1[0-2])$/.test(id);
}
export function parseStickerOperation(value,privateChannel=false){
 if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).sort().join(',')!==(privateChannel?'clientOperationId,content,recipientActorId,type':'clientOperationId,content,type')||
    value.type!=='message.create'||!validateClientOperationId(value.clientOperationId).ok||!value.content||Array.isArray(value.content)||typeof value.content!=='object'||
    Object.keys(value.content).join(',')!=='stickerId'||!isOrdinaryStickerId(value.content.stickerId))return null;
 return JSON.stringify({type:'message.create',clientOperationId:value.clientOperationId,
  ...(privateChannel?{recipientActorId:value.recipientActorId}:{}),content:{stickerId:value.content.stickerId}});
}
