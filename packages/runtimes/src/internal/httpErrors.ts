// The typed failure ladder that every release-feed fetch in this package reports
// through: the GitHub client and the two nodejs.org feeds alike. `GitHubReleaseFeed.ts`
// publishes the classes.

import * as Schema from "effect/Schema";
import type { HttpFailure } from "./http.js";
import { shownUrl } from "./shownUrl.js";

/**
 * GitHub rejected the credentials.
 *
 * @public
 */
export class AuthenticationError extends Schema.TaggedError<AuthenticationError>()("AuthenticationError", {
	/** How the request was authenticated when it was rejected. */
	method: Schema.Literals(["token", "anonymous"]),
}) {
	override get message(): string {
		return this.method === "token"
			? "GitHub rejected the token the request was sent with"
			: "GitHub rejected the request, which was sent without a token";
	}
}

/**
 * GitHub's rate limit was exhausted.
 *
 * `retryAfter` is what a caller needs to back off correctly, which is why it is
 * a structured field rather than prose in a message.
 *
 * @public
 */
export class RateLimitError extends Schema.TaggedError<RateLimitError>()("RateLimitError", {
	/** Seconds to wait before retrying, when GitHub said. */
	retryAfter: Schema.optionalKey(Schema.Number),
	/** The request quota for the window. Zero when GitHub did not say. */
	limit: Schema.Number,
	/** Requests left in the window. */
	remaining: Schema.Number,
}) {
	override get message(): string {
		const known = [
			...(this.limit > 0 ? [`${this.remaining} of ${this.limit} requests left in the window`] : []),
			...(this.retryAfter !== undefined ? [`retry after ${this.retryAfter}s`] : []),
		];
		return ["GitHub's rate limit refused the request", ...(known.length > 0 ? [known.join(", ")] : [])].join(": ");
	}
}

/**
 * A request did not complete, or completed with an unusable status.
 *
 * @public
 */
export class NetworkError extends Schema.TaggedError<NetworkError>()("NetworkError", {
	/** The URL that failed. */
	url: Schema.String,
	/** The HTTP status, when there was a response at all. */
	status: Schema.optionalKey(Schema.Number),
	/** The underlying transport failure. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		const what = this.status === undefined ? "could not be completed" : `answered HTTP ${this.status}`;
		return `the request to ${shownUrl(this.url)} ${what}`;
	}
}

/**
 * A feed responded, but not with the shape this package expects.
 *
 * An operator-facing signal that an upstream feed changed.
 *
 * @public
 */
export class ResponseParseError extends Schema.TaggedError<ResponseParseError>()("ResponseParseError", {
	/** The URL whose body could not be decoded. */
	source: Schema.String,
	/** The decoding failure. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `the response from ${shownUrl(this.source)} is not in the expected shape`;
	}
}

/**
 * Every way a fetch against a release feed can fail.
 *
 * @public
 */
export type GitHubReleaseFeedError = AuthenticationError | RateLimitError | NetworkError | ResponseParseError;

/**
 * Materialize the engine's raw failure record into the public error ladder.
 *
 * The transport (`http.ts`) never imports these classes: it returns raw
 * records, and this is the single place they become errors.
 *
 * `method` is what the *caller* actually sent, not a guess, so the
 * `"anonymous"` arm of `AuthenticationError` is reachable.
 *
 * @internal
 */
export const mapHttpFailure = (failure: HttpFailure, method: "token" | "anonymous"): GitHubReleaseFeedError => {
	switch (failure._kind) {
		case "auth":
			return new AuthenticationError({ method });
		case "rateLimit":
			return new RateLimitError({
				...(failure.retryAfter !== undefined ? { retryAfter: failure.retryAfter } : {}),
				limit: failure.limit,
				remaining: failure.remaining,
			});
		case "network":
			return new NetworkError({
				url: failure.url,
				...(failure.status !== undefined ? { status: failure.status } : {}),
				cause: failure.cause,
			});
		case "parse":
			return new ResponseParseError({ source: failure.source, cause: failure.cause });
	}
};
