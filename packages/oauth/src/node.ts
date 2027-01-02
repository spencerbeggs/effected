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

/** Opens the person's browser, and the error for one that did not open. */
export * as Browser from "./node/Browser.js";
/** Receives the authorization code on `127.0.0.1`. */
export * as LoopbackCallback from "./node/LoopbackCallback.js";
/** One stored sign-in, used and refreshed by several processes. */
export * as Session from "./node/Session.js";
/** Keeps the tokens of a sign-in, in a file, with the system keychain or in memory. */
export * as TokenStore from "./node/TokenStore.js";
