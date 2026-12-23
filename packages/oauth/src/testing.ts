/**
 * Test helpers for `@effected/oauth`: an authorization server in memory, for
 * tests that sign in, refresh and sign out through the real `OAuthClient`
 * with no network.
 *
 * @packageDocumentation
 */

export type { OAuthEndpoints } from "./OAuthClient.js";
export type { TestAuthBehaviour, TestAuthGrant, TestAuthRequest, TestAuthServerOptions } from "./TestAuthServer.js";
export { TestAuthServer } from "./TestAuthServer.js";
