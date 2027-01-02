/**
 * What a sign-in needs of the machine it runs on: `LoopbackCallback`, which
 * receives the authorization code on `127.0.0.1`, `Browser`, which opens the
 * authorize URL, `TokenStore`, which keeps the tokens for every process of the
 * application, and `Session`, which puts them together and answers an access
 * token.
 *
 * Only this entry imports `node:` modules. The root runs without it.
 *
 * @packageDocumentation
 */

export { Browser, BrowserError } from "./Browser.js";
export type { LoopbackCallbackOptions, LoopbackListener } from "./LoopbackCallback.js";
export { CallbackError, LoopbackCallback } from "./LoopbackCallback.js";
// The types alone, for `Session` and `SignInRecord`: the classes themselves are the root's.
export type { CallbackIssuer, OAuthClient, OAuthClientOptions, OAuthEndpoints } from "./OAuthClient.js";
export type {
	OAuthExpiredError,
	OAuthMetadataError,
	OAuthRequestFailedError,
	OAuthSaveFailedError,
} from "./OAuthError.js";
export type { SessionOptions, SignInOptions, SignInWithOpenOptions } from "./Session.js";
export { Session, SignInRequiredError } from "./Session.js";
export type { StoredTokenSet, TokenSet } from "./TokenSet.js";
export type { SignInRecord, TokenStoreOptions, TokenStoreShape } from "./TokenStore.js";
export { TokenStore, TokenStoreError } from "./TokenStore.js";
