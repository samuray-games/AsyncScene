import { bindInvitedGameDeviceKeyBinding } from "./invited-game-device-key-binding.mjs";

const CHALLENGE_VERSION = "INVITED-GAME-KEY-CHALLENGE-V1";
const BINDING_VERSION = "INVITED-GAME-DEVICE-KEY-BINDING-V1";
const SHA256_HEX = /^[0-9a-f]{64}$/;
const PURPOSE_CODES = Object.freeze({ registration: 1, login: 2 });
const INPUT_FIELDS = Object.freeze(["version", "purpose", "publicJwk"]);
const VERIFY_FIELDS = Object.freeze([
  "version",
  "purpose",
  "publicJwk",
  "verifiedCeremonyChallengeBytes",
  "expectedChallengeBytes",
]);
const JWK_ALLOWED_FIELDS = Object.freeze([
  "kty", "crv", "x", "y", "ext", "key_ops", "use", "alg",
]);
const JWK_REQUIRED_FIELDS = Object.freeze(["kty", "crv", "x", "y"]);
const DOMAIN = Uint8Array.from(
  "POLEMIA\0INVITED-GAME-KEY-CHALLENGE\0",
  character => character.charCodeAt(0),
);
const FINGERPRINT_LENGTH = 32;
const RANDOM_LENGTH = 32;
const FRAME_LENGTH = DOMAIN.length + 2 + FINGERPRINT_LENGTH + RANDOM_LENGTH;
const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });
const TYPED_ARRAY_PROTO = Object.getPrototypeOf(Uint8Array.prototype);
const TYPED_ARRAY_LENGTH_GETTER = Object.getOwnPropertyDescriptor(TYPED_ARRAY_PROTO, "length").get;

function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function snapshotDataFields(value, allowedFields, requiredFields) {
  if (!isPlainRecord(value)) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== "string" || !allowedFields.includes(key))
      || requiredFields.some(key => !keys.includes(key))) {
    return null;
  }

  const snapshot = Object.create(null);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined
        || !Object.hasOwn(descriptor, "value")
        || descriptor.get !== undefined
        || descriptor.set !== undefined) {
      return null;
    }
    Object.defineProperty(snapshot, key, {
      value: descriptor.value,
      enumerable: true,
    });
  }
  return Object.freeze(snapshot);
}

function snapshotPublicJwk(value) {
  const jwk = snapshotDataFields(value, JWK_ALLOWED_FIELDS, JWK_REQUIRED_FIELDS);
  if (jwk === null || Object.hasOwn(jwk, "d")) return null;
  return jwk;
}

function cryptoProvider() {
  const provider = globalThis.crypto;
  if (provider === null || typeof provider !== "object") return null;
  const subtle = provider.subtle;
  if (subtle === null
      || typeof subtle !== "object"
      || typeof subtle.importKey !== "function"
      || typeof subtle.exportKey !== "function"
      || typeof subtle.digest !== "function"
      || typeof provider.getRandomValues !== "function") {
    return null;
  }
  return { provider, subtle };
}

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function publicKeyFingerprint(publicJwk, subtle) {
  try {
    const key = await subtle.importKey(
      "jwk",
      publicJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["verify"],
    );
    const spkiDer = await subtle.exportKey("spki", key);
    if (!(spkiDer instanceof ArrayBuffer) || spkiDer.byteLength === 0) return null;
    const digest = await subtle.digest("SHA-256", spkiDer);
    if (!(digest instanceof ArrayBuffer) || digest.byteLength !== FINGERPRINT_LENGTH) return null;
    const digestBytes = new Uint8Array(digest);
    const digestHex = hex(digestBytes);
    const checked = await bindInvitedGameDeviceKeyBinding({
      version: BINDING_VERSION,
      publicJwk,
      devicePublicKeySha256: digestHex,
    });
    if (checked?.outcome === "unavailable") return UNAVAILABLE;
    if (checked?.outcome !== "bound") return null;
    return { digestBytes, digestHex };
  } catch (_) {
    return null;
  }
}

function exactChallengeBytes(value) {
  if (value === null || typeof value !== "object"
      || Object.getPrototypeOf(value) !== Uint8Array.prototype) {
    return null;
  }
  const length = Reflect.apply(TYPED_ARRAY_LENGTH_GETTER, value, []);
  if (length !== FRAME_LENGTH) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== FRAME_LENGTH
      || keys.some((key, index) => key !== String(index))) {
    return null;
  }
  const copy = new Uint8Array(FRAME_LENGTH);
  for (let index = 0; index < FRAME_LENGTH; index += 1) copy[index] = value[index];
  return copy;
}

function frame(purpose, fingerprintBytes, randomBytes) {
  const result = new Uint8Array(FRAME_LENGTH);
  let offset = 0;
  result.set(DOMAIN, offset);
  offset += DOMAIN.length;
  result[offset++] = 1; // Binary frame version 1.
  result[offset++] = PURPOSE_CODES[purpose];
  result.set(fingerprintBytes, offset);
  offset += FINGERPRINT_LENGTH;
  result.set(randomBytes, offset);
  return result;
}

function parseFrame(bytes) {
  for (let index = 0; index < DOMAIN.length; index += 1) {
    if (bytes[index] !== DOMAIN[index]) return null;
  }
  let offset = DOMAIN.length;
  if (bytes[offset++] !== 1) return null;
  const purposeCode = bytes[offset++];
  if (purposeCode !== PURPOSE_CODES.registration && purposeCode !== PURPOSE_CODES.login) return null;
  const fingerprintBytes = bytes.slice(offset, offset + FINGERPRINT_LENGTH);
  return { purposeCode, fingerprintBytes };
}

function sameBytes(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

/**
 * Make versioned, purpose-separated challenge bytes for a validated game signing key.
 * The caller must invoke this on the server and retain the exact returned bytes in its
 * own server-side ceremony state. This module does not issue WebAuthn ceremonies or store state.
 */
export async function issueInvitedGameKeyChallenge(input) {
  try {
    const request = snapshotDataFields(input, INPUT_FIELDS, INPUT_FIELDS);
    if (request === null
        || request.version !== CHALLENGE_VERSION
        || !Object.hasOwn(PURPOSE_CODES, request.purpose)) {
      return REJECTED;
    }
    const jwk = snapshotPublicJwk(request.publicJwk);
    if (jwk === null) return REJECTED;
    const crypto = cryptoProvider();
    if (crypto === null) return UNAVAILABLE;
    const fingerprint = await publicKeyFingerprint(jwk, crypto.subtle);
    if (fingerprint === UNAVAILABLE) return UNAVAILABLE;
    if (fingerprint === null) return REJECTED;

    const randomBytes = new Uint8Array(RANDOM_LENGTH);
    crypto.provider.getRandomValues(randomBytes);
    return Object.freeze({
      outcome: "issued",
      challengeBytes: frame(request.purpose, fingerprint.digestBytes, randomBytes),
    });
  } catch (_) {
    return REJECTED;
  }
}

/**
 * Compare an opaque challenge returned by a separately verified ceremony with the exact
 * challenge bytes retained by the server for this purpose. Only after byte-for-byte match
 * is the embedded game-key fingerprint checked and returned. The caller must supply bytes
 * from the trusted ceremony verifier and server-owned expected challenge state.
 *
 * This function does not perform WebAuthn verification, consume a challenge, authorize an
 * account, apply invite policy, or check origin/RP settings; those remain upstream.
 */
export async function verifyInvitedGameKeyChallenge(input) {
  try {
    const request = snapshotDataFields(input, VERIFY_FIELDS, VERIFY_FIELDS);
    if (request === null
        || request.version !== CHALLENGE_VERSION
        || !Object.hasOwn(PURPOSE_CODES, request.purpose)) {
      return REJECTED;
    }
    const jwk = snapshotPublicJwk(request.publicJwk);
    if (jwk === null) return REJECTED;
    const verifiedBytes = exactChallengeBytes(request.verifiedCeremonyChallengeBytes);
    const expectedBytes = exactChallengeBytes(request.expectedChallengeBytes);
    if (verifiedBytes === null || expectedBytes === null
        || !sameBytes(verifiedBytes, expectedBytes)) {
      return REJECTED;
    }

    const parsed = parseFrame(verifiedBytes);
    if (parsed === null || parsed.purposeCode !== PURPOSE_CODES[request.purpose]) return REJECTED;

    const crypto = cryptoProvider();
    if (crypto === null) return UNAVAILABLE;
    const fingerprint = await publicKeyFingerprint(jwk, crypto.subtle);
    if (fingerprint === UNAVAILABLE) return UNAVAILABLE;
    if (fingerprint === null || !sameBytes(parsed.fingerprintBytes, fingerprint.digestBytes)) {
      return REJECTED;
    }

    return Object.freeze({
      outcome: "matched",
      devicePublicKeySha256: hex(parsed.fingerprintBytes),
    });
  } catch (_) {
    return REJECTED;
  }
}
