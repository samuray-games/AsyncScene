// Draft ordinary gameplay entry, not an authentication or HTTP handler.
// The existing application owner must supply its established person record.
// This creates one independent ordinary gameplay profile for that person;
// the prior rankless pilot and browser-local game are not input sources.
import { createOrdinaryProgressStore } from './ordinary-progress-store.mjs';

// Same ordinary identity mapping for entry and future battle owner. Result
// fits the existing wire id syntax/length; no legacy draft rows are migrated.
// The namespace is reserved for this separate ordinary gameplay profile.
export function ordinaryNetworkActorId(establishedPerson) {
  const personId = establishedPerson?.personId;
  if (typeof personId !== 'string' || !/^[A-Za-z0-9_-]{1,47}$/.test(personId)) {
    throw new Error('Established game person required');
  }
  return 'ordinary-network-' + personId;
}

export function createOrdinaryNetworkEntry(db, establishedPerson) {
  const actorId = ordinaryNetworkActorId(establishedPerson);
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

// Ordinary citizen colors are the single current tier, not cumulative unlocks.
// Mirrors Data.allowedColorsByInfluence(influence, "citizen"), including the
// ordinary non-mafia cap. No black tier is made available to a citizen.
export function ordinaryAllowedColorsByInfluence(influence) {
  if (!Number.isSafeInteger(influence) || influence < 0) throw new Error('Invalid ordinary influence');
  return [influence < 6 ? 'y' : influence < 15 ? 'o' : 'r'];
}

// Business response composition for an existing established person record.
// The ordinary application owner provides its own current display metadata;
// admitted profiles derive color from the saved canonical influence; unavailable
// profiles retain the established metadata for the existing wire contract.
export function createOrdinaryNetworkProfileView(db, establishedPerson) {
  const entry = createOrdinaryNetworkEntry(db, establishedPerson);
  const {displayName, allowedColors} = establishedPerson;
  if (typeof displayName !== 'string' || Array.from(displayName).length < 1 ||
      Array.from(displayName).length > 64 || !Array.isArray(allowedColors) ||
      allowedColors.length < 1 || allowedColors.length > 4 ||
      !allowedColors.every(color => ['y','o','r','k'].includes(color))) {
    throw new Error('Established ordinary game profile metadata required');
  }
  const colors = [...allowedColors];
  const withMetadata = profile => ({
    ...profile,
    displayName,
    allowedColors: profile.ordinaryProgress.kind === 'available'
      ? ordinaryAllowedColorsByInfluence(profile.ordinaryProgress.progress.influence)
      : [...colors]
  });
  return Object.freeze({
    async readOwnOrdinaryProfile() {
      return withMetadata(await entry.readOwnOrdinaryProfile());
    },
    async enterNewOrdinaryProfile() {
      const admission = await entry.enterNewOrdinaryProfile();
      return {...admission, profile:withMetadata(admission.profile)};
    }
  });
}
