/**
 * OAuth sign-in for a program that acts for a person, such as a CLI or a
 * local MCP server: the authorization-code flow with PKCE and no client
 * secret, refresh, revocation, the token set they answer, and the issuer's
 * endpoints read from its metadata. `@effected/oauth/node` opens the browser,
 * receives its callback, and shares one stored sign-in between processes.
 * No `node:` import, so it runs on Cloudflare Workers and in browsers.
 *
 * @packageDocumentation
 */

/** The client of one issuer: authorize URL, code exchange, refresh, revocation, and the errors they fail with. */
export * as OAuthClient from "./OAuthClient.js";
/** An issuer's endpoints, read from the metadata it publishes. */
export * as OAuthMetadata from "./OAuthMetadata.js";
/** The random values of one sign-in: the PKCE pair and the `state`. */
export * as Pkce from "./Pkce.js";
/** The tokens a sign-in gives, their expiry, and the codec that writes them for a store. */
export * as TokenSet from "./TokenSet.js";
