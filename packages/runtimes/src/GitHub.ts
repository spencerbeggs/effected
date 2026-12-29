// Talking to GitHub: pluggable authentication, a REST client, and the typed
// failure ladder that every network fetch in this package reports through.
//
// The two nodejs.org feeds reuse this ladder rather than minting a parallel
// one, so the module is named for its dominant user rather than for the
// lowest common denominator.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type { HttpFailure } from "./internal/http.js";
import { paginate } from "./internal/http.js";
import { shownUrl } from "./internal/shownUrl.js";
import { Attr } from "./internal/telemetry.js";

// ── Errors ───────────────────────────────────────────────────────────────────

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
 * The engine (`internal/http.ts`) never imports these classes — it returns raw
 * records and this is the single place they become errors. That is what keeps
 * the transport layer free of the facade and the import graph acyclic.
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

// ── Wire schemas ─────────────────────────────────────────────────────────────

/**
 * A tag as `GET /repos/{owner}/{repo}/tags` returns it.
 *
 * @public
 */
export class GitHubTag extends Schema.Class<GitHubTag>("GitHubTag")({
	name: Schema.String,
}) {}

/**
 * A release as `GET /repos/{owner}/{repo}/releases` returns it.
 *
 * @public
 */
export class GitHubReleaseEntry extends Schema.Class<GitHubReleaseEntry>("GitHubReleaseEntry")({
	tag_name: Schema.String,
	draft: Schema.Boolean,
	prerelease: Schema.Boolean,
	published_at: Schema.NullOr(Schema.String),
}) {}

// ── Authentication ───────────────────────────────────────────────────────────

/**
 * The shape of a GitHub credential: something that can produce request headers.
 *
 * Making this a service rather than a concrete token is what lets GitHub App
 * authentication live outside this package. App auth needs JWT signing and an
 * installation-token exchange, which means a runtime dependency — forbidden in
 * a boundary-tier package. A consumer who needs it supplies their own
 * `Layer<GitHubAuth>` that mints installation tokens; nothing else changes.
 *
 * @public
 */
export interface GitHubAuthShape {
	/** Headers to attach to each GitHub request. */
	readonly headers: Effect.Effect<Readonly<Record<string, string>>, AuthenticationError>;
}

const bearer = (token: Redacted.Redacted<string>): Readonly<Record<string, string>> => ({
	authorization: `Bearer ${Redacted.value(token)}`,
});

/**
 * Read the credentials as `Redacted` from the start.
 *
 * `Config.String` would hand back a plain string that only becomes `Redacted` at
 * the `bearer` call — a window in which the secret is an ordinary value that any
 * log, span annotation or error rendering could pick up. `Config.Redacted` closes
 * the window: the token is never a bare string anywhere in this module.
 */
const patConfig = Config.Redacted("GITHUB_PERSONAL_ACCESS_TOKEN").pipe(Config.option);
const tokenConfig = Config.Redacted("GITHUB_TOKEN").pipe(Config.option);

/**
 * How GitHub requests are authenticated.
 *
 * @public
 */
export class GitHubAuth extends Context.Service<GitHubAuth, GitHubAuthShape>()("@effected/runtimes/GitHubAuth") {
	/**
	 * Send no credentials. GitHub allows this, at a much lower rate limit.
	 */
	static readonly anonymous: Layer.Layer<GitHubAuth> = Layer.succeed(GitHubAuth)({
		headers: Effect.succeed({}),
	});

	/**
	 * Authenticate with a personal access token.
	 *
	 * This returns a fresh layer per call, so bind it to a constant rather than
	 * calling it inline twice — layers are memoized by reference.
	 */
	static readonly token = (token: Redacted.Redacted<string>): Layer.Layer<GitHubAuth> =>
		Layer.succeed(GitHubAuth)({ headers: Effect.succeed(bearer(token)) });

	/**
	 * Detect a credential from the environment, preferring an explicit PAT.
	 *
	 * Precedence is `GITHUB_PERSONAL_ACCESS_TOKEN`, then `GITHUB_TOKEN`, then
	 * unauthenticated. The variables are read through `Config`, so a test can swap
	 * the `ConfigProvider` instead of mutating `process.env`.
	 */
	static readonly layer: Layer.Layer<GitHubAuth> = Layer.effect(
		GitHubAuth,
		Effect.gen(function* () {
			const pat = yield* patConfig;
			const token = yield* tokenConfig;

			if (Option.isSome(pat)) {
				if (Option.isSome(token)) {
					yield* Effect.logWarning("Both GITHUB_PERSONAL_ACCESS_TOKEN and GITHUB_TOKEN are set; using the former");
				}
				return { headers: Effect.succeed(bearer(pat.value)) };
			}
			if (Option.isSome(token)) {
				return { headers: Effect.succeed(bearer(token.value)) };
			}
			return { headers: Effect.succeed({}) };
		}).pipe(
			// Both reads are optional, so the only way they fail is a broken
			// ConfigProvider — a wiring defect, not something a caller recovers from.
			Effect.orDie,
		),
	);
}

// ── Release feed ─────────────────────────────────────────────────────────────

/**
 * How much of a paginated listing to fetch.
 *
 * Both fields must be positive integers. A `NaN` or fractional value is a
 * wiring bug, not a data condition, and dies rather than failing typed.
 *
 * The fields are declared here rather than inherited from the engine's
 * `PageOptions`, which is internal: a `@public` signature may not name a type a
 * consumer cannot import.
 *
 * @public
 */
export interface GitHubReleaseFeedListOptions {
	/** Items per page. Defaults to 100, GitHub's maximum. */
	readonly perPage?: number;
	/** Pages to fetch. Defaults to 5, and is capped regardless. */
	readonly pages?: number;
}

/**
 * The GitHub REST operations this package needs.
 *
 * @public
 */
export interface GitHubReleaseFeedShape {
	/** List a repository's tags, newest first. */
	readonly listTags: (
		owner: string,
		repo: string,
		options?: GitHubReleaseFeedListOptions,
	) => Effect.Effect<ReadonlyArray<GitHubTag>, GitHubReleaseFeedError>;
	/** List a repository's releases, newest first. */
	readonly listReleases: (
		owner: string,
		repo: string,
		options?: GitHubReleaseFeedListOptions,
	) => Effect.Effect<ReadonlyArray<GitHubReleaseEntry>, GitHubReleaseFeedError>;
}

const TagList = Schema.Array(GitHubTag);
const ReleaseList = Schema.Array(GitHubReleaseEntry);

const listUrl = (owner: string, repo: string, kind: "tags" | "releases") => (page: number, perPage: number) =>
	`https://api.github.com/repos/${owner}/${repo}/${kind}?per_page=${perPage}&page=${page}`;

const GITHUB_HEADERS = {
	accept: "application/vnd.github+json",
	"x-github-api-version": "2022-11-28",
} as const;

/**
 * A repository's tags and releases, read from the GitHub REST API.
 *
 * Programs against `HttpClient` from `effect` core, so the package stays
 * boundary tier and a consumer can supply any transport. Every failure is on
 * the {@link GitHubReleaseFeedError} ladder.
 *
 * @public
 */
export class GitHubReleaseFeed extends Context.Service<GitHubReleaseFeed, GitHubReleaseFeedShape>()(
	"@effected/runtimes/GitHubReleaseFeed",
) {
	/**
	 * The client, requiring an `HttpClient` and a `GitHubAuth` from the context.
	 */
	static readonly layer: Layer.Layer<GitHubReleaseFeed, never, HttpClient.HttpClient | GitHubAuth> = Layer.effect(
		GitHubReleaseFeed,
		Effect.gen(function* () {
			const auth = yield* GitHubAuth;
			const http = yield* HttpClient.HttpClient;

			const list = <A, I>(
				owner: string,
				repo: string,
				kind: "tags" | "releases",
				schema: Schema.Codec<ReadonlyArray<A>, ReadonlyArray<I>>,
				options: GitHubReleaseFeedListOptions | undefined,
			): Effect.Effect<ReadonlyArray<A>, GitHubReleaseFeedError> =>
				Effect.gen(function* () {
					const headers = yield* auth.headers;
					// The credential is whatever the `GitHubAuth` layer produced, so the
					// only honest reading of "how was this request authenticated" is the
					// header that actually went out.
					const method = headers.authorization === undefined ? "anonymous" : "token";
					return yield* paginate(listUrl(owner, repo, kind), schema, { ...GITHUB_HEADERS, ...headers }, options).pipe(
						Effect.mapError((failure) => mapHttpFailure(failure, method)),
					);
				}).pipe(Effect.provideService(HttpClient.HttpClient, http));

			return {
				listTags: Effect.fn("effected.runtimes.GitHubReleaseFeed.listTags")(function* (owner, repo, options) {
					yield* Effect.annotateCurrentSpan({ [Attr.githubOwner]: owner, [Attr.githubRepo]: repo });
					return yield* list(owner, repo, "tags", TagList, options);
				}, SpanSeal.seal),
				listReleases: Effect.fn("effected.runtimes.GitHubReleaseFeed.listReleases")(function* (owner, repo, options) {
					yield* Effect.annotateCurrentSpan({ [Attr.githubOwner]: owner, [Attr.githubRepo]: repo });
					return yield* list(owner, repo, "releases", ReleaseList, options);
				}, SpanSeal.seal),
			};
		}),
	);

	/**
	 * The client with batteries: environment-detected auth over `fetch`.
	 *
	 * The common wiring, in one import. Use {@link GitHubReleaseFeed.layer} directly
	 * to supply your own credential or transport.
	 */
	static readonly layerDefault: Layer.Layer<GitHubReleaseFeed> = GitHubReleaseFeed.layer.pipe(
		Layer.provide(Layer.mergeAll(GitHubAuth.layer, FetchHttpClient.layer)),
	);
}
