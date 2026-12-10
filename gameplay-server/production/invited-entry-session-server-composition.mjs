import { createInvitedEntryHttpAdapter } from "./invited-entry-http-adapter.mjs";
import { createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn } from "./invited-registration-webauthn-adapter.mjs";
import { createInvitedLoginPrivateComposition } from "./invited-login-private-composition.mjs";

const OPTION_FIELDS = Object.freeze([
  "proofDb", "gameplayDb", "issuer", "context", "audience", "expectedOrigin", "expectedRPID",
  "apiOrigin", "expectedDestinationOrigin", "allowedPageOrigins", "rpName",
  "maxInviteLifetimeMs", "registrationLifetimeMs", "webauthnTimeoutMs",
  "proofLifetimeMs", "maxProofLifetimeMs", "maxAssertionBytes", "maxClockSkewMs",
  "sessionLifetimeMs", "gameKey", "authorizeOwnerIssuance", "matchGameKey",
  "allocateId", "allocateSessionId", "now",
]);

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function exactOptions(value) {
  if (!isRecord(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== OPTION_FIELDS.length
      || keys.some(key => typeof key !== "string" || !OPTION_FIELDS.includes(key))) return false;
  return OPTION_FIELDS.every(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && Object.hasOwn(descriptor, "value")
      && descriptor.get === undefined && descriptor.set === undefined;
  });
}

function validD1Binding(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && typeof value.prepare === "function" && typeof value.batch === "function";
}

function canonicalHttpsOrigin(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value
      && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

function positiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Opt-in server-side source composition. It exposes a Request/Response handler
 * and a separately held owner-issuance capability; it adds no route mount and
 * is not imported by the default Worker. Keep both returned methods inside a
 * trusted server constructor and never expose issueOwnerInvite as an HTTP route.
 *
 * proofDb is deliberately the same server binding for invite/registration and
 * private login proof/ceremony state. gameplayDb remains a distinct binding for
 * the existing session commit authority. Supply separately provisioned D1
 * bindings; the factory does not infer or create either database.
 */
export function createInvitedEntrySessionServerComposition(options) {
  if (!exactOptions(options)) {
    throw new TypeError("Complete explicit invited-entry server configuration is required");
  }
  const {
    proofDb, gameplayDb, issuer, context, audience, expectedOrigin, expectedRPID,
    apiOrigin, expectedDestinationOrigin, allowedPageOrigins, rpName,
    maxInviteLifetimeMs, registrationLifetimeMs, webauthnTimeoutMs,
    proofLifetimeMs, maxProofLifetimeMs, maxAssertionBytes, maxClockSkewMs,
    sessionLifetimeMs, gameKey, authorizeOwnerIssuance, matchGameKey,
    allocateId, allocateSessionId, now,
  } = options;

  if (!validD1Binding(proofDb) || !validD1Binding(gameplayDb) || proofDb === gameplayDb) {
    throw new TypeError("Separate explicit proof/registration and gameplay D1 bindings are required");
  }
  if (typeof now !== "function" || typeof authorizeOwnerIssuance !== "function"
      || typeof matchGameKey !== "function" || typeof allocateId !== "function"
      || typeof allocateSessionId !== "function") {
    throw new TypeError("Trusted owner, key-match, allocation, and clock capabilities are required");
  }
  if (typeof issuer !== "string" || typeof context !== "string" || typeof audience !== "string"
      || typeof expectedOrigin !== "string" || typeof expectedRPID !== "string"
      || typeof apiOrigin !== "string" || typeof expectedDestinationOrigin !== "string"
      || typeof rpName !== "string" || gameKey === null || gameKey === undefined) {
    throw new TypeError("Fixed issuer, context, origins, RP, and game key are required");
  }
  if (!canonicalHttpsOrigin(expectedOrigin) || !canonicalHttpsOrigin(apiOrigin)
      || !canonicalHttpsOrigin(expectedDestinationOrigin) || apiOrigin !== expectedDestinationOrigin
      || !Array.isArray(allowedPageOrigins)
      || !allowedPageOrigins.every(canonicalHttpsOrigin)
      || !allowedPageOrigins.includes(expectedOrigin)) {
    throw new TypeError("Canonical HTTPS origins including the WebAuthn page origin are required");
  }
  if (![maxInviteLifetimeMs, registrationLifetimeMs, webauthnTimeoutMs, proofLifetimeMs,
    maxProofLifetimeMs, maxAssertionBytes, maxClockSkewMs, sessionLifetimeMs]
      .every(positiveSafeInteger)
      || proofLifetimeMs > maxProofLifetimeMs) {
    throw new TypeError("Positive bounded proof, ceremony, assertion, and session lifetimes are required");
  }

  const pageOrigins = Object.freeze([...allowedPageOrigins]);
  const registration = createInvitedRegistrationLinkAuthorityWithSimpleWebAuthn({
    db: proofDb,
    expectedIssuer: issuer,
    expectedContext: context,
    expectedOrigin,
    expectedRpId: expectedRPID,
    rpName,
    maxInviteLifetimeMs,
    registrationLifetimeMs,
    webauthnTimeoutMs,
    authorizeOwnerIssuance,
    matchGameKey,
    allocateId,
    now,
  });
  const login = createInvitedLoginPrivateComposition({
    proofDb,
    gameplayDb,
    issuer,
    audience,
    expectedOrigin,
    expectedRPID,
    apiOrigin,
    proofLifetimeMs,
    maxProofLifetimeMs,
    maxAssertionBytes,
    maxClockSkewMs,
    sessionLifetimeMs,
    now,
    allocateSessionId,
  });
  const handleRequest = createInvitedEntryHttpAdapter({
    registrationAuthority: registration.registrationAuthority,
    beginRegistration: registration.beginRegistration,
    loginComposition: login,
    gameKey,
    expectedDestinationOrigin,
    allowedPageOrigins: pageOrigins,
  });

  return Object.freeze({
    handleRequest,
    issueOwnerInvite: registration.issueOwnerInvite,
  });
}
