const BINDING_VERSION = "INVITED-GAME-DEVICE-KEY-BINDING-V1";
const SHA256_HEX = /^[0-9a-f]{64}$/;
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const INPUT_FIELDS = Object.freeze(["version", "publicJwk", "devicePublicKeySha256"]);
const JWK_ALLOWED_FIELDS = Object.freeze(["kty", "crv", "x", "y", "ext", "key_ops", "use", "alg"]);
const JWK_REQUIRED_FIELDS = Object.freeze(["kty", "crv", "x", "y"]);
const BOUND = Object.freeze({ outcome: "bound" });
const REJECTED = Object.freeze({ outcome: "rejected" });
const UNAVAILABLE = Object.freeze({ outcome: "unavailable" });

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

function isCanonicalP256Coordinate(value) {
  if (typeof value !== "string" || value.length !== 43) return false;
  let accumulator = 0;
  let bitCount = 0;
  let byteCount = 0;

  for (const character of value) {
    const digit = BASE64URL.indexOf(character);
    if (digit < 0) return false;
    accumulator = (accumulator << 6) | digit;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      byteCount += 1;
      accumulator &= bitCount === 0 ? 0 : (1 << bitCount) - 1;
    }
  }

  // A 32-byte coordinate encodes to 43 unpadded base64url chars with two zero pad bits.
  return byteCount === 32 && bitCount === 2 && accumulator === 0;
}

function isVerifyOnlyKeyOps(value) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes("0") || !keys.includes("length")) return false;
  const item = Object.getOwnPropertyDescriptor(value, "0");
  const length = Object.getOwnPropertyDescriptor(value, "length");
  return item !== undefined
    && Object.hasOwn(item, "value")
    && item.value === "verify"
    && length !== undefined
    && Object.hasOwn(length, "value")
    && length.value === 1;
}

function validPublicP256Jwk(value) {
  const jwk = snapshotDataFields(value, JWK_ALLOWED_FIELDS, JWK_REQUIRED_FIELDS);
  if (jwk === null
      || jwk.kty !== "EC"
      || jwk.crv !== "P-256"
      || !isCanonicalP256Coordinate(jwk.x)
      || !isCanonicalP256Coordinate(jwk.y)) {
    return null;
  }
  if (Object.hasOwn(jwk, "d")
      || Object.hasOwn(jwk, "ext") && jwk.ext !== true
      || Object.hasOwn(jwk, "key_ops") && !isVerifyOnlyKeyOps(jwk.key_ops)
      || Object.hasOwn(jwk, "use") && jwk.use !== "sig"
      || Object.hasOwn(jwk, "alg") && jwk.alg !== "ES256") {
    return null;
  }
  return jwk;
}

/**
 * Bind a validated public ECDSA P-256 JWK to the SHA-256 digest of its canonical
 * SPKI DER bytes. devicePublicKeySha256 must be taken only from an already-verified
 * trusted proof; this code-only codec does not verify a proof or create a producer.
 * Its version is intentionally explicit, and no session, actor, or permission is returned.
 */
export async function bindInvitedGameDeviceKeyBinding(input) {
  try {
    const snapshot = snapshotDataFields(input, INPUT_FIELDS, INPUT_FIELDS);
    if (snapshot === null
        || snapshot.version !== BINDING_VERSION
        || typeof snapshot.devicePublicKeySha256 !== "string"
        || !SHA256_HEX.test(snapshot.devicePublicKeySha256)) {
      return REJECTED;
    }

    const publicJwk = validPublicP256Jwk(snapshot.publicJwk);
    if (publicJwk === null) return REJECTED;

    const subtle = globalThis.crypto?.subtle;
    if (!subtle
        || typeof subtle.importKey !== "function"
        || typeof subtle.exportKey !== "function"
        || typeof subtle.digest !== "function") {
      return UNAVAILABLE;
    }

    const key = await subtle.importKey(
      "jwk",
      publicJwk,
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["verify"],
    );
    const spkiDer = await subtle.exportKey("spki", key);
    if (!(spkiDer instanceof ArrayBuffer) || spkiDer.byteLength === 0) return REJECTED;

    const digest = await subtle.digest("SHA-256", spkiDer);
    if (!(digest instanceof ArrayBuffer) || digest.byteLength !== 32) return REJECTED;
    const computed = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    return computed === snapshot.devicePublicKeySha256 ? BOUND : REJECTED;
  } catch (_) {
    return REJECTED;
  }
}

/** Use only key material bound by the existing server-side ceremony verifier. */
export function createVerifiedRegistrationGameKeyMatcher({ serverGameKey, context } = {}) {
  if (typeof serverGameKey !== "string" || serverGameKey.length === 0 || serverGameKey.length > 512
      || typeof context !== "string" || context.length === 0) {
    throw new TypeError("Trusted registration key configuration is required");
  }
  return async function matchGameKey(input, signedDeviceKey) {
    const proof = input?.verifiedProof;
    if (input?.gameKey !== serverGameKey || input.expectedContext !== context
        || proof?.verified !== true || proof.context !== context
        || typeof proof.publicKeySha256 !== "string" || !SHA256_HEX.test(proof.publicKeySha256)) return null;
    const attested = validPublicP256Jwk(signedDeviceKey);
    if (!attested) return null;
    const publicKeyJwk = input.storedPublicKeyJwk ?? attested;
    for (const publicJwk of new Set([attested, publicKeyJwk])) {
      const binding = await bindInvitedGameDeviceKeyBinding({
        version: BINDING_VERSION, publicJwk, devicePublicKeySha256: proof.publicKeySha256,
      });
      if (binding.outcome !== "bound") return null;
    }
    return Object.freeze({ matched: true, publicKeySha256: proof.publicKeySha256, publicKeyJwk });
  };
}
