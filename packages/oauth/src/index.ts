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

export type { CallbackIssuer, OAuthClientOptions, OAuthEndpoints } from "./OAuthClient.js";
export { OAuthClient } from "./OAuthClient.js";
export { OAuthExpiredError, OAuthMetadataError, OAuthRequestFailedError, OAuthSaveFailedError } from "./OAuthError.js";
export { OAuthMetadata } from "./OAuthMetadata.js";
export { Pkce } from "./Pkce.js";
export type { StoredTokenSet } from "./TokenSet.js";
export { TokenSet } from "./TokenSet.js";
