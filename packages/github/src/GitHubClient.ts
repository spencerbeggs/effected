import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import type * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type * as GitHubError from "./GitHubError.js";
import type * as GraphQL from "./GraphQL.js";
import { DEFAULT_API_VERSION } from "./internal/apiVersion.js";
import { confineDouble } from "./internal/clientDouble.js";
import { makeClientShape } from "./internal/clientShape.js";
import type { RateLimitSnapshot } from "./internal/rateLimitSnapshot.js";
import { unstubbed } from "./internal/unstubbed.js";
import type { PageOptions } from "./PageOptions.js";
import type * as Rest from "./Rest.js";
import type { RetryPolicy } from "./RetryPolicy.js";

export { RateLimitSnapshot } from "./internal/rateLimitSnapshot.js";

/**
 * The typed GitHub transport: one request, one paginated read, one GraphQL
 * document, and whatever the rate-limit headers last said.
 *
 * @remarks
 * Every member is an `Effect`, a `Stream`, or a function returning one — the
 * rule that keeps `Layer.mock` and `layerTest(Partial<Shape>)` useful. That
 * includes `rateLimit`, which is an `Effect`-valued property rather than a
 * getter for exactly this reason. The one plain value is `apiVersion`, a
 * string fixed at construction that no double needs to stub.
 *
 * @public
 */
export interface GitHubClientShape {
	/**
	 * One request. The route types both the parameters and the returned `data`.
	 *
	 * @remarks
	 * The request carries this client's token to the configured base URL and
	 * nowhere else. A `baseUrl` or `url` parameter (through a cast), or a
	 * route that resolves to another origin, fails `kind: "refused"` with no
	 * status and nothing sent.
	 *
	 * **Interrupting aborts the request.** An interrupt (an `Effect.timeout`, a
	 * cancelled caller) interrupts the request on the application's
	 * `HttpClient`, a body read included, and the attempt is not retried. The
	 * call returns once that request has ended.
	 *
	 * @example
	 * ```ts
	 * import { GitHubClient } from "@effected/github";
	 * import { Effect } from "effect";
	 *
	 * const defaultBranch = Effect.gen(function* () {
	 *   const client = yield* GitHubClient;
	 *   const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
	 *   return repo.default_branch; // string — no cast, no hand-written interface
	 * });
	 * ```
	 */
	readonly request: <R extends Rest.Route>(
		route: R,
		params: Rest.Params<R>,
	) => Effect.Effect<Rest.Data<R>, GitHubError.GitHubError>;

	/**
	 * A route GitHub does not describe in its OpenAPI schema, or one whose live
	 * shape differs from it.
	 *
	 * @remarks
	 * The `schema` is **mandatory**. This is an escape hatch from the route
	 * table, never from typing: the payload still arrives decoded, and a shape
	 * mismatch fails as `kind: "decode"` rather than surfacing as a value nobody
	 * checked. The attestation calls use it, because the api-version the client
	 * sends puts the response on a contract the generated types do not describe.
	 *
	 * The token goes to the configured base URL and nowhere else. An
	 * absolute-URL route (`"POST https://host/path"`, which the transport would
	 * send as written) on another origin, a `baseUrl`, `url`, `request` or `method`
	 * parameter, or a template that expands to another host fails
	 * `kind: "refused"` with no status and nothing sent. A body field the
	 * transport would otherwise read as an option, such as a webhook configuration's
	 * `url`, goes inside `data`, which is sent as the whole body.
	 */
	readonly requestDecoded: <A, I>(
		route: string,
		params: Record<string, unknown> & Rest.RequestExtras & { readonly baseUrl?: never },
		schema: Schema.Codec<A, I>,
	) => Effect.Effect<A, GitHubError.GitHubError>;

	/**
	 * Collect every page of a paginating route, honoring {@link PageOptions.PageOptions}.
	 *
	 * @remarks
	 * Handing this a non-paginating route is a compile error.
	 *
	 * Every page goes to the configured host. A route or parameter that
	 * resolves elsewhere is refused before the first request, and a `Link`
	 * header whose next page names another origin fails the walk
	 * `kind: "refused"` before that page is requested, rather than sending the
	 * token there or ending the walk early as if the collection were complete.
	 *
	 * A 409 on the first page is an empty list, on every route, unless `options`
	 * says `firstPageConflict: "fail"`. On a later page it fails the walk.
	 *
	 * **Interrupting aborts the request.** An interrupt (an `Effect.timeout`, a
	 * cancelled caller) interrupts the request on the application's
	 * `HttpClient`, a body read included, and the attempt is not retried. The
	 * call returns once that request has ended.
	 */
	readonly paginate: <R extends Rest.PaginatingRoute>(
		route: R,
		params: Rest.Params<R>,
		options?: PageOptions,
	) => Effect.Effect<ReadonlyArray<Rest.Item<R>>, GitHubError.GitHubError>;

	/**
	 * The same traversal as a `Stream`, for when the caller decides where to stop.
	 *
	 * @remarks
	 * Lazy in requests: a downstream `Stream.take` stops the walk rather than
	 * filtering pages that were already fetched. Confined to the configured
	 * host, and reading a first-page 409, exactly as
	 * {@link GitHubClientShape.paginate} does.
	 *
	 * **Interrupting aborts the request.** An interrupt (an `Effect.timeout`, a
	 * cancelled caller) interrupts the request on the application's
	 * `HttpClient`, a body read included, and the attempt is not retried. The
	 * call returns once that request has ended.
	 */
	readonly paginateStream: <R extends Rest.PaginatingRoute>(
		route: R,
		params: Rest.Params<R>,
		options?: PageOptions,
	) => Stream.Stream<Rest.Item<R>, GitHubError.GitHubError>;

	/**
	 * Run a GraphQL document: encode its variables, send it, and decode its answer.
	 *
	 * @remarks
	 * A variable the document's `variables` schema refuses, or one JSON cannot
	 * hold, fails with kind `"refused"` and nothing is sent.
	 */
	readonly graphql: <A, V extends Record<string, unknown>>(
		document: GraphQL.Document<A, V>,
		variables: V,
	) => Effect.Effect<A, GraphQL.GitHubGraphQLError>;

	/**
	 * What GitHub's rate-limit headers said on the most recent response.
	 *
	 * @remarks
	 * Observation, not policy: **nothing here throttles on your behalf.** The
	 * client retries a rate-limited failure with GitHub's own advised delay, and
	 * a caller that wants to pace itself proactively reads this.
	 */
	readonly rateLimit: Effect.Effect<Option.Option<RateLimitSnapshot>>;

	/**
	 * The REST api-version this client pins, as sent in `x-github-api-version`.
	 *
	 * @remarks
	 * A plain value, not an `Effect`: it is fixed when the client is built and
	 * reading it does no work. Resource services read it to shape a request for
	 * the version it goes out under — a body field one version requires and a
	 * later one removed, say. Calendar versions are `YYYY-MM-DD`, so two of them
	 * compare correctly as strings: `client.apiVersion < "2026-03-10"`.
	 *
	 * A call that sets its own `x-github-api-version` header goes out under that
	 * version instead; this is the version of every other call.
	 */
	readonly apiVersion: string;
}

/**
 * How a client layer is built.
 *
 * @public
 */
export interface GitHubClientOptions {
	/** The token every request authenticates with. */
	readonly token: Redacted.Redacted<string>;
	/** Retry behavior. Defaults to {@link RetryPolicy.default}; {@link RetryPolicy.none} disables it. */
	readonly retry?: RetryPolicy | undefined;
	/** A GitHub Enterprise API root, e.g. `https://github.acme.com/api/v3`. */
	readonly baseUrl?: string | undefined;
	/** Prepended to the client's own user agent, `@effected/github`. */
	readonly userAgent?: string | undefined;
	/**
	 * The REST api-version every request pins, sent as `x-github-api-version`.
	 * Defaults to `"2026-03-10"`.
	 *
	 * @remarks
	 * Without the header GitHub serves its oldest supported version, which it
	 * deprecates and then sunsets, so the client always sends one. A call that
	 * sets its own `x-github-api-version` header keeps it: the per-call header
	 * wins over this option.
	 *
	 * A GitHub Enterprise Server release that predates the default version
	 * rejects the header, so a client pointed at one through `baseUrl` sets the
	 * newest version that server supports here.
	 *
	 * Must be a calendar version, `YYYY-MM-DD`. Anything else is a wiring
	 * mistake and kills the fiber building the client, with a defect naming
	 * this option, rather than reaching GitHub as a header it rejects.
	 */
	readonly apiVersion?: string | undefined;
}

const dies = unstubbed(
	"GitHubClient.makeTest",
	"pass an override, or use GitHubClient.layerFixture for recorded responses.",
);

/**
 * The typed GitHub API client.
 *
 * @remarks
 * The route is the key. `@octokit/types` generates a map from GitHub's OpenAPI
 * description that carries every endpoint's parameter and response shapes, and
 * this client's `request` consumes it — so a caller writes a route
 * literal and gets both sides typed, with no callback, no type parameter to
 * invent, and no cast.
 *
 * Nothing here asks the caller to invent a response type: the route literal is
 * the only thing written, and a mismatch between a route and its parameters is
 * a compile error.
 *
 * @example
 * ```ts
 * import { GitHubClient } from "@effected/github";
 * import { Effect, Layer, Redacted } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const release = yield* client.request("GET /repos/{owner}/{repo}/releases/latest", {
 *     owner: "effect-ts",
 *     repo: "effect",
 *   });
 *   return release.tag_name;
 * });
 *
 * // The application provides the HTTP client once, at the edge.
 * const layer = GitHubClient.layerFromToken({ token: Redacted.make("ghp_example") }).pipe(
 *   Layer.provide(FetchHttpClient.layer),
 * );
 * Effect.runPromise(program.pipe(Effect.provide(layer)));
 * ```
 *
 * @public
 */
export class GitHubClient extends Context.Service<GitHubClient, GitHubClientShape>()("@effected/github/GitHubClient") {
	/**
	 * A client authenticated with a token you already hold.
	 *
	 * @remarks
	 * This module imports the package's own REST transport and nothing heavier;
	 * no `@octokit/*` package ships at runtime (`@octokit/types` is types only).
	 * A consumer that
	 * only ever authenticates with a token never links the GitHub App JWT signer,
	 * because the App-authenticated layer lives in `GitHubApp` — a different
	 * module — rather than as a third static here.
	 *
	 * **Requires the application's `HttpClient`**, read once when the layer
	 * builds; every request, page and GraphQL call goes through it. Provide a
	 * plain client, such as `FetchHttpClient.layer`:
	 *
	 * - **no base URL and no credential of its own** — the client sends absolute
	 *   URLs and its own `authorization` header, and a client that rewrites
	 *   either sends the token somewhere else or replaces it;
	 * - **no retries** — this client retries by its own {@link RetryPolicy},
	 *   driven by GitHub's rate-limit headers, so a retrying client multiplies
	 *   the attempts.
	 *
	 * The client sends no trace context to GitHub and follows redirects
	 * (dropping the credential on a hop to another origin). A client that fails
	 * on a status (`HttpClient.filterStatusOk`) is tolerated: the refusal is read
	 * back as the response it carried, so classification is unchanged. Tracing
	 * and timeouts on the client are the application's own.
	 *
	 * Each request also produces core's HTTP client span, under this client's
	 * own span; an application turns it off with core's
	 * `HttpClient.TracerDisabledWhen`. A fetch-backed client follows redirects
	 * itself, so one request is one counted attempt; with a client that does not,
	 * this client follows them, and each hop counts as an attempt in the HTTP
	 * metrics.
	 */
	static readonly layerFromToken = (
		options: GitHubClientOptions,
	): Layer.Layer<GitHubClient, never, HttpClient.HttpClient> => Layer.effect(this, makeClientShape(options));

	/**
	 * A client authenticated from configuration, `GITHUB_TOKEN` by default.
	 *
	 * @remarks
	 * Reads through the ambient `ConfigProvider`, not `process.env`, so a test
	 * provides a provider instead of mutating the environment and a non-Actions
	 * consumer can source the token however it likes.
	 *
	 * Construction fails with core's `ConfigError` when no token is configured.
	 *
	 * Requires the application's `HttpClient`, on the same terms as
	 * {@link GitHubClient.layerFromToken}.
	 */
	static readonly layerFromConfig = (
		options: Omit<GitHubClientOptions, "token"> & { readonly name?: string | undefined } = {},
	): Layer.Layer<GitHubClient, Config.ConfigError, HttpClient.HttpClient> =>
		Layer.effect(
			this,
			Effect.gen(function* () {
				const token = yield* Config.Redacted(options.name ?? "GITHUB_TOKEN");
				return yield* makeClientShape({ ...options, token });
			}),
		);

	/**
	 * An in-memory double: stub the members a test exercises, and every other
	 * member **dies** naming itself.
	 *
	 * @remarks
	 * No request member has an honest default. A fabricated response — an empty list, a
	 * made-up sha — would leak into the code under test as fact, so the double
	 * fails loudly instead, which also makes it proof that a test touches nothing
	 * but what it stubbed.
	 *
	 * `rateLimit` answers `Option.none()` and `apiVersion` the live default,
	 * because a real client legitimately answers both without a request.
	 *
	 * It refuses what the live client refuses, before any override runs: a
	 * `baseUrl`, `url`, `request` or `method` parameter (a body field called
	 * `url` goes inside `data`), or a route that resolves off github.com's REST
	 * root, fails `kind: "refused"` with no status. So does a body JSON cannot
	 * hold, such as a `bigint` or a value that holds itself, and a method that is
	 * not an HTTP method; `graphql` refuses such variables with a
	 * {@link GraphQL.GitHubGraphQLError} of the same kind. A double has no
	 * configured base, so an absolute-URL route must name `api.github.com`.
	 *
	 * For recorded responses that page for real, use `GitHubFixtures.layer` from
	 * `@effected/github/testing`.
	 */
	static readonly makeTest = (overrides: Partial<GitHubClientShape> = {}): GitHubClientShape =>
		confineDouble({
			request: overrides.request ?? (() => dies("request")),
			requestDecoded: overrides.requestDecoded ?? (() => dies("requestDecoded")),
			paginate: overrides.paginate ?? (() => dies("paginate")),
			paginateStream: overrides.paginateStream ?? (() => Stream.fromEffect(dies("paginateStream"))),
			graphql: overrides.graphql ?? (() => dies("graphql")),
			rateLimit: overrides.rateLimit ?? Effect.succeed(Option.none()),
			// Every real client has one, and the default is what it would answer.
			apiVersion: overrides.apiVersion ?? DEFAULT_API_VERSION,
		});

	/** {@link GitHubClient.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<GitHubClientShape> = {}): Layer.Layer<GitHubClient> =>
		Layer.succeed(GitHubClient, GitHubClient.makeTest(overrides));
}
