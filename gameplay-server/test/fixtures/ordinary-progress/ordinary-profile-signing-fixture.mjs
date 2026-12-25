// Test-only fictional session using the unchanged native identity tables.
import {webcrypto} from 'node:crypto';
export async function insertFictionalProfileSession(db,{personId,tag,now,origin}){
 const sessionId='fictional_session_'+tag,deviceId='fictional_device_'+tag;
 const key=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const jwk=await webcrypto.subtle.exportKey('jwk',key.publicKey);
 await db.batch([
  db.prepare('INSERT INTO gameplay_persons VALUES (?,?)').bind(personId,now),
  db.prepare('INSERT INTO gameplay_identity_actor_security VALUES (?,1,1,NULL,?)').bind(personId,now),
  db.prepare('INSERT INTO gameplay_identity_devices VALUES (?,?,1,?,NULL,?)').bind(deviceId,personId,JSON.stringify(jwk),now),
  db.prepare('INSERT INTO gameplay_identity_sessions VALUES (?,?,?,?,1,1,1,?,?,NULL)').bind(sessionId,personId,deviceId,origin,now,now+900000)
 ]);
 return {personId,sessionId,key};
}
export async function signedProfileFixtureRequest(id,{n,method='POST',body='{"action":"enter"}',now,origin,path=method==='GET'?'/v1/me':'/v1/ordinary-profile'}){
 const text=method==='GET'||method==='HEAD'?'':body;
 const hash=Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(text))).toString('hex');
 const nonce='fictional_nonce_'+String(n).padStart(4,'0');
 const data=['K1-SIG-V1',method,path,hash,nonce,String(now),id.sessionId].join('\n');
 const signature=await webcrypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},id.key.privateKey,new TextEncoder().encode(data));
 return new Request(origin+path,{method,headers:{'Content-Type':'application/json','Session-Id':id.sessionId,'Signature-Nonce':nonce,'Signature-Timestamp':String(now),Signature:Buffer.from(signature).toString('base64url')},...(method==='GET'||method==='HEAD'?{}:{body:text})});
}
