const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const REJECTED = Object.freeze({ outcome: "rejected" });
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const MAX_ENTRY_ASSERTION_BYTES = 65_536;
const REGISTRATION_FIELDS = Object.freeze(["proofEnvelope", "gameKey", "credentialEnrollmentEnvelope"]);
const LOGIN_FIELDS = Object.freeze([
  "ceremonyId", "ceremonyDigest", "devicePublicKeySha256", "assertionBytes",
]);

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function snapshotAllowed(value, allowedFields, requiredFields) {
  if (!isRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || !allowedFields.includes(key))
      || requiredFields.some(key => !keys.includes(key))) return null;

  const copy = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined || descriptor.set !== undefined) return null;
    Object.defineProperty(copy, key, { value: descriptor.value, enumerable: true });
  }
  return Object.freeze(copy);
}

function trustedMethodObject(value, method) {
  try {
    if (!isRecord(value) || !Object.isFrozen(value) || Reflect.ownKeys(value).length !== 1
        || Reflect.ownKeys(value)[0] !== method) return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, method);
    return Boolean(descriptor && Object.hasOwn(descriptor, "value")
      && typeof descriptor.value === "function" && descriptor.get === undefined && descriptor.set === undefined);
  } catch {
    return false;
  }
}

function exactResult(value, fields) {
  return snapshotAllowed(value, fields, fields);
}

function registrationResult(value) {
  const result = exactResult(value, ["outcome"]);
  if (!result || !["registered", "already_registered", "rejected", "unavailable"].includes(result.outcome)) {
    return UNAVAILABLE;
  }
  return Object.freeze({ outcome: result.outcome });
}

function loginResult(value) {
  const outcome = isRecord(value) ? value.outcome : null;
  if (outcome === "already_committed") return exactResult(value, ["outcome"])
    ? Object.freeze({ outcome }) : UNAVAILABLE;
  if (outcome === "committed") {
    const result = exactResult(value, ["outcome", "sessionId"]);
    if (!result || !OPAQUE_ID.test(result.sessionId)) return UNAVAILABLE;
    return Object.freeze({ outcome, sessionId: result.sessionId });
  }
  if (outcome === "rejected" || outcome === "unavailable") {
    return exactResult(value, ["outcome"]) ? Object.freeze({ outcome }) : UNAVAILABLE;
  }
  return UNAVAILABLE;
}

/**
 * Compose the existing server-owned registration and private login capabilities
 * into the small function contract a future game entry mount can call. The
 * supplied objects must come from the existing registration and login factories,
 * with their already-approved issuer, verifier, canonical stores, challenge
 * checks, and session authority bound by the server. This module selects no new
 * issuer, constructs no verifier, exposes no HTTP route, and owns no database.
 * Keep the returned methods server-side; never hand raw invite or identity data
 * to the registration callback, or accept identity/session claims as input.
 */
export function createTrustedInvitedEntryComposition({ registrationAuthority, loginComposition } = {}) {
  if (!trustedMethodObject(registrationAuthority, "register")
      || !trustedMethodObject(loginComposition, "finishInvitedLoginV1")) {
    throw new TypeError("Trusted registration and private login callbacks are required");
  }

  async function registerInvitedViewer(value) {
    let input;
    try {
      input = snapshotAllowed(value, REGISTRATION_FIELDS, ["proofEnvelope", "gameKey"]);
    } catch {
      return REJECTED;
    }
    if (!input || !isRecord(input.proofEnvelope)
        || Object.hasOwn(input, "credentialEnrollmentEnvelope")
          && !isRecord(input.credentialEnrollmentEnvelope)) return REJECTED;
    try {
      return registrationResult(await registrationAuthority.register(input));
    } catch {
      return UNAVAILABLE;
    }
  }

  async function finishInvitedViewerLoginV1(value) {
    try {
      const pending = snapshotAllowed(value, LOGIN_FIELDS, LOGIN_FIELDS);
      if (!pending || typeof pending.ceremonyId !== "string" || !OPAQUE_ID.test(pending.ceremonyId)
          || typeof pending.ceremonyDigest !== "string" || !/^[0-9a-f]{64}$/u.test(pending.ceremonyDigest)
          || typeof pending.devicePublicKeySha256 !== "string"
          || !/^[0-9a-f]{64}$/u.test(pending.devicePublicKeySha256)
          || !(pending.assertionBytes instanceof Uint8Array)
          || !(pending.assertionBytes.buffer instanceof ArrayBuffer)
          || pending.assertionBytes.byteLength === 0
          || pending.assertionBytes.byteLength > MAX_ENTRY_ASSERTION_BYTES) return REJECTED;
      const detached = Object.freeze({
        ceremonyId: pending.ceremonyId,
        ceremonyDigest: pending.ceremonyDigest,
        devicePublicKeySha256: pending.devicePublicKeySha256,
        assertionBytes: new Uint8Array(pending.assertionBytes),
      });
      return loginResult(await loginComposition.finishInvitedLoginV1(detached));
    } catch {
      return UNAVAILABLE;
    }
  }

  return Object.freeze({ registerInvitedViewer, finishInvitedViewerLoginV1 });
}
