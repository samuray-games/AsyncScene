const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const REJECTED = Object.freeze({ outcome: "rejected" });
const OPAQUE_ID = /^[A-Za-z0-9_-]{16,128}$/u;
const BEGIN_CHALLENGE = /^[A-Za-z0-9_-]{16,1024}$/u;
const BEGIN_DIGEST = /^[0-9a-f]{64}$/u;
const MAX_ENTRY_ASSERTION_BYTES = 65_536;
const MAX_DTO_DEPTH = 16;
const MAX_DTO_NODES = 1_024;
const MAX_DTO_VALUE_BYTES = 65_536;
const MAX_DTO_TOTAL_BYTES = 262_144;
const ARRAY_BUFFER_CONSTRUCTOR = ArrayBuffer;
const UINT8_ARRAY_CONSTRUCTOR = Uint8Array;
const REFLECT_APPLY = Reflect.apply;
const TYPED_ARRAY_PROTOTYPE = Object.getPrototypeOf(UINT8_ARRAY_CONSTRUCTOR.prototype);
const ARRAY_BUFFER_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  ARRAY_BUFFER_CONSTRUCTOR.prototype,
  "byteLength",
).get;
const TYPED_ARRAY_BYTE_LENGTH_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteLength",
).get;
const TYPED_ARRAY_BYTE_OFFSET_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "byteOffset",
).get;
const TYPED_ARRAY_BUFFER_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  "buffer",
).get;
const TYPED_ARRAY_NAME_GETTER = Object.getOwnPropertyDescriptor(
  TYPED_ARRAY_PROTOTYPE,
  Symbol.toStringTag,
).get;
const TYPED_ARRAY_SET = TYPED_ARRAY_PROTOTYPE.set;
const UTF8 = new TextEncoder();
const REGISTRATION_FIELDS = Object.freeze(["proofEnvelope", "gameKey", "credentialEnrollmentEnvelope"]);
const ENROLLMENT_FIELDS = Object.freeze([
  "proofEnvelope", "ceremonyId", "credentialEnvelope", "votingKeyProofEnvelope",
]);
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

  const copy = Object.create(Object.getPrototypeOf(value));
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

function addDtoBytes(budget, byteLength) {
  if (byteLength > MAX_DTO_VALUE_BYTES || budget.bytes + byteLength > MAX_DTO_TOTAL_BYTES) {
    throw new TypeError("Registration DTO exceeds its size bound");
  }
  budget.bytes += byteLength;
}

function tryGetArrayBufferByteLength(value) {
  try {
    return REFLECT_APPLY(ARRAY_BUFFER_BYTE_LENGTH_GETTER, value, []);
  } catch {
    return null;
  }
}

function tryGetTypedArrayName(value) {
  try {
    return REFLECT_APPLY(TYPED_ARRAY_NAME_GETTER, value, []);
  } catch {
    return undefined;
  }
}

function copyByteRange(sourceBuffer, sourceByteOffset, byteLength) {
  const source = new UINT8_ARRAY_CONSTRUCTOR(sourceBuffer, sourceByteOffset, byteLength);
  const copy = new UINT8_ARRAY_CONSTRUCTOR(byteLength);
  REFLECT_APPLY(TYPED_ARRAY_SET, copy, [source]);
  return copy;
}

function cloneDto(value, budget, depth = 0) {
  budget.nodes += 1;
  if (budget.nodes > MAX_DTO_NODES || depth > MAX_DTO_DEPTH) {
    throw new TypeError("Registration DTO exceeds its structure bound");
  }
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Unsupported registration DTO number");
    return value;
  }
  if (typeof value === "string") {
    if (value.length > MAX_DTO_VALUE_BYTES) throw new TypeError("Registration DTO string is too large");
    addDtoBytes(budget, UTF8.encode(value).byteLength);
    return value;
  }
  const arrayBufferByteLength = tryGetArrayBufferByteLength(value);
  if (arrayBufferByteLength !== null) {
    addDtoBytes(budget, arrayBufferByteLength);
    const copy = copyByteRange(value, 0, arrayBufferByteLength);
    return REFLECT_APPLY(TYPED_ARRAY_BUFFER_GETTER, copy, []);
  }
  if (tryGetTypedArrayName(value) === "Uint8Array") {
    const byteLength = REFLECT_APPLY(TYPED_ARRAY_BYTE_LENGTH_GETTER, value, []);
    const byteOffset = REFLECT_APPLY(TYPED_ARRAY_BYTE_OFFSET_GETTER, value, []);
    const sourceBuffer = REFLECT_APPLY(TYPED_ARRAY_BUFFER_GETTER, value, []);
    addDtoBytes(budget, byteLength);
    return copyByteRange(sourceBuffer, byteOffset, byteLength);
  }
  if (typeof value !== "object") throw new TypeError("Unsupported registration DTO value");
  if (budget.ancestors.has(value)) throw new TypeError("Cyclic registration DTO is unsupported");

  budget.ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype || value.length > MAX_DTO_NODES) {
        throw new TypeError("Unsupported registration DTO array");
      }
      const keys = Reflect.ownKeys(value);
      if (keys.length !== value.length + 1 || keys[keys.length - 1] !== "length") {
        throw new TypeError("Sparse or extended registration DTO array is unsupported");
      }
      const copy = [];
      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
          throw new TypeError("Unsupported registration DTO array item");
        }
        copy.push(cloneDto(descriptor.value, budget, depth + 1));
      }
      return copy;
    }

    if (!isRecord(value)) throw new TypeError("Unsupported registration DTO object");
    const copy = Object.create(Object.getPrototypeOf(value));
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string" || key.length > 256) throw new TypeError("Unsupported registration DTO key");
      const keyBytes = UTF8.encode(key).byteLength;
      addDtoBytes(budget, keyBytes);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) {
        throw new TypeError("Registration DTO accessors and hidden properties are unsupported");
      }
      Object.defineProperty(copy, key, {
        value: cloneDto(descriptor.value, budget, depth + 1), enumerable: true,
      });
    }
    return copy;
  } finally {
    budget.ancestors.delete(value);
  }
}

function materializeRegistrationInput(value) {
  const input = snapshotAllowed(value, REGISTRATION_FIELDS, ["proofEnvelope", "gameKey"]);
  if (!input || !isRecord(input.proofEnvelope)
      || Object.hasOwn(input, "credentialEnrollmentEnvelope")
        && !isRecord(input.credentialEnrollmentEnvelope)) return null;

  const budget = { nodes: 0, bytes: 0, ancestors: new WeakSet() };
  const copy = Object.create(Object.getPrototypeOf(input));
  copy.proofEnvelope = cloneDto(input.proofEnvelope, budget);
  copy.gameKey = cloneDto(input.gameKey, budget);
  if (Object.hasOwn(input, "credentialEnrollmentEnvelope")) {
    const enrollment = snapshotAllowed(input.credentialEnrollmentEnvelope, ENROLLMENT_FIELDS, ENROLLMENT_FIELDS);
    if (!enrollment || typeof enrollment.ceremonyId !== "string" || !OPAQUE_ID.test(enrollment.ceremonyId)
        || !isRecord(enrollment.proofEnvelope) || !isRecord(enrollment.credentialEnvelope)
        || !isRecord(enrollment.votingKeyProofEnvelope)) return null;
    copy.credentialEnrollmentEnvelope = cloneDto(enrollment, budget);
  }
  return Object.freeze(copy);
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

function materializeBeginInput(value) {
  const input = snapshotAllowed(value, ["proofEnvelope"], ["proofEnvelope"]);
  if (!input || !isRecord(input.proofEnvelope)) return null;
  const budget = { nodes: 0, bytes: 0, ancestors: new WeakSet() };
  const proofEnvelope = cloneDto(input.proofEnvelope, budget);
  if (!isRecord(proofEnvelope)) return null;
  return Object.freeze({ proofEnvelope });
}

function beginLoginResult(value) {
  const outcome = isRecord(value) ? value.outcome : null;
  if (outcome === "rejected" || outcome === "unavailable") {
    return exactResult(value, ["outcome"]) ? Object.freeze({ outcome }) : UNAVAILABLE;
  }
  const result = exactResult(value, ["outcome", "ceremony"]);
  if (!result || outcome !== "begun") return UNAVAILABLE;
  const ceremony = exactResult(result.ceremony,
    ["ceremonyId", "challenge", "ceremonyDigest", "expiresAtMs"]);
  if (!ceremony || typeof ceremony.ceremonyId !== "string" || !OPAQUE_ID.test(ceremony.ceremonyId)
      || typeof ceremony.challenge !== "string" || !BEGIN_CHALLENGE.test(ceremony.challenge)
      || typeof ceremony.ceremonyDigest !== "string" || !BEGIN_DIGEST.test(ceremony.ceremonyDigest)
      || !Number.isSafeInteger(ceremony.expiresAtMs) || ceremony.expiresAtMs <= 0) {
    return UNAVAILABLE;
  }
  return Object.freeze({ outcome, ceremony: Object.freeze({
    ceremonyId: ceremony.ceremonyId,
    challenge: ceremony.challenge,
    ceremonyDigest: ceremony.ceremonyDigest,
    expiresAtMs: ceremony.expiresAtMs,
  }) });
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
export function createTrustedInvitedEntryComposition({
  registrationAuthority, loginComposition, loginBeginAuthority, enableLoginBegin = false,
} = {}) {
  if (typeof enableLoginBegin !== "boolean") {
    throw new TypeError("The invited-login begin adapter must be explicitly enabled or disabled");
  }
  if (!trustedMethodObject(registrationAuthority, "register")
      || !trustedMethodObject(loginComposition, "finishInvitedLoginV1")
      || enableLoginBegin && !trustedMethodObject(loginBeginAuthority, "beginInvitedLoginV1")) {
    throw new TypeError("Trusted registration and private login callbacks are required");
  }

  async function registerInvitedViewer(value) {
    let input;
    try {
      input = materializeRegistrationInput(value);
    } catch {
      return REJECTED;
    }
    if (!input) return REJECTED;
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

  const composition = { registerInvitedViewer, finishInvitedViewerLoginV1 };
  if (enableLoginBegin) {
    composition.beginInvitedViewerLoginV1 = async function beginInvitedViewerLoginV1(value) {
      let input;
      try {
        input = materializeBeginInput(value);
      } catch {
        return REJECTED;
      }
      if (!input) return REJECTED;
      try {
        return beginLoginResult(await loginBeginAuthority.beginInvitedLoginV1(input));
      } catch {
        return UNAVAILABLE;
      }
    };
  }
  return Object.freeze(composition);
}
