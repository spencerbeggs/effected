import * as Schema from "effect/Schema";

/**
 * What GitHub's rate-limit headers said on the most recent REST response.
 *
 * @remarks
 * Every REST response carries `x-ratelimit-remaining`, `x-ratelimit-limit` and
 * `x-ratelimit-reset`; the client parses them into this and keeps the latest
 * one. Read it through the client's `rateLimit` member when you want to pace
 * yourself — **nothing in this package throttles on your behalf.**
 *
 * The cell lives inside the client layer that writes it, so there is nothing
 * extra to provide: reading it through the client is the only way.
 *
 * @public
 */
export class RateLimitSnapshot extends Schema.Class<RateLimitSnapshot>("RateLimitSnapshot")({
	/** Requests left in the current window. */
	remaining: Schema.Int,
	/** The window's ceiling. */
	limit: Schema.Int,
	/** When the window resets, as epoch **seconds** — GitHub's own unit. */
	resetEpochSeconds: Schema.Int,
}) {
	/** Milliseconds until the window resets, relative to `nowMillis`, floored at zero. */
	millisUntilReset(nowMillis: number): number {
		return Math.max(0, this.resetEpochSeconds * 1000 - nowMillis);
	}

	/** True when the budget is spent. */
	get isExhausted(): boolean {
		return this.remaining <= 0;
	}
}
