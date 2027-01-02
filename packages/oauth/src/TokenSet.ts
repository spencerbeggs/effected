/**
 * The tokens of a sign-in: the set an exchange or a refresh answers, whether
 * it has expired, and the codec that writes it for a store.
 *
 * @packageDocumentation
 */

import * as Duration from "effect/Duration";
import type { TokenSet } from "./internal/tokenSet.js";

export type { Stored } from "./internal/tokenSet.js";
export { FromStored, TokenSet } from "./internal/tokenSet.js";

/** How long before its end a token counts as expired: time for a request that carries it, and for a clock that is off. */
const SKEW: Duration.Input = "60 seconds";

/**
 * Whether the access token has ended at `now`, or will within `skew`.
 *
 * @remarks
 * A set with no `expiresAt` is never expired: only the API can say so.
 *
 * @param tokens - The set to look at.
 * @param now - The time, in milliseconds since the epoch, such as `Clock.currentTimeMillis` answers.
 * @param skew - How long before its end a token counts as expired, 60 seconds by default.
 *
 * @public
 */
export const isExpired = (tokens: TokenSet, now: number, skew: Duration.Input = SKEW): boolean =>
	tokens.expiresAt !== undefined && now >= tokens.expiresAt - Duration.toMillis(skew);
