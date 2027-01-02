// What a step of `OAuthClient` tells `Session`, which its errors do not say.
import * as Context from "effect/Context";

/**
 * - `granted`: the issuer answered a refresh with new tokens, so the one that was sent is spent. A `validate` may fail
 *   with anything after that, an `OAuthRequestFailedError` of another client included.
 * - `no_revocation_endpoint`: there is nowhere to send a revocation, which fails as `not_sent` like one sent offline.
 */
export type Point = "granted" | "no_revocation_endpoint";

/** Called when a step reaches a point. */
export const Reached = Context.Reference<(point: Point) => void>("@effected/oauth/internal/Reached", {
	defaultValue: () => () => {},
});
