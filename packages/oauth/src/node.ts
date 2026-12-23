/**
 * What a sign-in needs of the machine it runs on: `LoopbackCallback`, which
 * receives the authorization code on `127.0.0.1`, and `Browser`, which opens
 * the authorize URL.
 *
 * Only this entry imports `node:` modules. The root runs without it.
 *
 * @packageDocumentation
 */

export { Browser, BrowserError } from "./Browser.js";
export type { LoopbackCallbackOptions, LoopbackListener } from "./LoopbackCallback.js";
export { CallbackError, LoopbackCallback } from "./LoopbackCallback.js";
