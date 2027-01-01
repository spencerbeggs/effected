// A repository's tags and releases over the GitHub REST API, and the typed
// failure ladder that every release-feed fetch in this package reports through.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { GitHubAuth } from "./GitHubAuth.js";
import { paginate } from "./internal/http.js";
import type { GitHubReleaseFeedError } from "./internal/httpErrors.js";
import { mapHttpFailure } from "./internal/httpErrors.js";
import { Attr } from "./internal/telemetry.js";

export {
	AuthenticationError,
	type GitHubReleaseFeedError,
	NetworkError,
	RateLimitError,
	ResponseParseError,
} from "./internal/httpErrors.js";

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
