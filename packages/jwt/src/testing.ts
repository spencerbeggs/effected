/**
 * Test helpers for `@effected/jwt`: a network-free issuer whose tokens verify
 * through the real `JwksResolver`.
 *
 * @packageDocumentation
 */

/**
 * A network-free OIDC issuer: a generated key pair, a signer and the layers that verify its tokens.
 *
 * @public
 */
export * as TestIssuer from "./testing/TestIssuer.js";
