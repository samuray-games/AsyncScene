// Draft ordinary gameplay entry, not an authentication or HTTP handler.
// The existing application owner must supply its established person record.
// This creates one independent ordinary gameplay profile for that person;
// the prior rankless pilot and browser-local game are not input sources.
import { createOrdinaryProgressStore } from './ordinary-progress-store.mjs';

export function createOrdinaryNetworkEntry(db, establishedPerson) {
  const personId = establishedPerson?.personId;
  if (typeof personId !== 'string' || !personId || personId !== personId.trim()) {
    throw new Error('Established game person required');
  }
  // Stable, distinct ordinary gameplay namespace. This is a game profile ID,
  // not a credential; the server owner must resolve the person beforehand.
  const actorId = 'ordinary-network:' + personId;
  const store = createOrdinaryProgressStore(db);
  const profile = ordinaryProgress => ({
    actorId,
    role: 'citizen',
    ordinaryProgressMode: 'server-owned',
    ordinaryProgress
  });

  async function readOwnOrdinaryProfile() {
    const view = await store.readExistingOrdinaryCitizen(actorId);
    return profile(view);
  }

  // A separate explicit gameplay operation; never called by profile reads.
  // Repeating admission uses the existing profile rather than resetting it.
  async function enterNewOrdinaryProfile() {
    const admission = await store.admitNewOrdinaryCitizen(actorId);
    if (admission.kind !== 'saved' && admission.kind !== 'already_present') {
      return { kind: admission.kind, profile: profile({ kind: 'unavailable' }) };
    }
    return { kind: admission.kind, profile: profile(admission.view) };
  }

  return Object.freeze({ readOwnOrdinaryProfile, enterNewOrdinaryProfile });
}
