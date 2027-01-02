/**
 * Test helpers for `@effected/oauth`: an authorization server in memory, for
 * tests that sign in, refresh and sign out through the real `OAuthClient`
 * with no network.
 *
 * @packageDocumentation
 */

/** An OAuth authorization server in memory, behind an `HttpClient`. */
export * as TestAuthServer from "./testing/TestAuthServer.js";
