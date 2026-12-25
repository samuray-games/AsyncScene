// Local composed product fixture ONLY. Explicit registration of a disposable
// fixture DB enables the draft; no configured/live Worker or route uses this.
import { createOrdinaryBattlePersistence } from './ordinary-battle-persistence.mjs';
const fixtures=new WeakMap();
export function registerOrdinaryJointFixture(db,config){fixtures.set(db,createOrdinaryBattlePersistence(db,config));}
export async function runJointFixtureTransition(db,statement,state){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeTransition(statement,state):statement.run();
}
export async function runJointFixtureVoteClose(db,nativeStatements,voteId,winner){
 const persistence=fixtures.get(db);
 return persistence?persistence.runNativeVoteClose(nativeStatements,voteId,winner):db.batch(nativeStatements);
}
