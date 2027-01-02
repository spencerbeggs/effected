import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { GitHubError } from "./GitHubError.js";
import type { GraphQLDocument } from "./GraphQL.js";
import { GitHubGraphQLError } from "./GraphQL.js";
import { API_VERSION_PATTERN, DEFAULT_API_VERSION } from "./internal/apiVersion.js";
import { rawRequestRefusal, refusedRequest } from "./internal/confinement.js";
import { withDownload } from "./internal/downloads.js";
import { fromArray, paginate } from "./internal/paginate.js";
import { Attr } from "./internal/telemetry.js";
import { expandOnDotcom, makeTransport } from "./internal/transport.js";
import { unstubbed } from "./internal/unstubbed.js";
import { DOTCOM_API_BASE_URL, originOf, uploadsBaseUrlFor, withUploadChannel } from "./internal/uploads.js";
import { graphqlBody, wireRefusal } from "./internal/wireBody.js";
import type { RateLimitSnapshot } from "./Resilience.js";
import { RetryPolicy } from "./Resilience.js";
import type * as Rest from "./Rest.js";
import type { PageOptions } from "./Rest.js";

/** GitHub's own maximum page size, and the default this package requests. */
const DEFAULT_PER_PAGE = 100;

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
	) => Effect.Effect<Rest.Data<R>, GitHubError>;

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
	) => Effect.Effect<A, GitHubError>;

	/**
	 * Collect every page of a paginating route, honoring {@link PageOptions}.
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
	) => Effect.Effect<ReadonlyArray<Rest.Item<R>>, GitHubError>;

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
	) => Stream.Stream<Rest.Item<R>, GitHubError>;

	/**
	 * Run a GraphQL document: encode its variables, send it, and decode its answer.
	 *
	 * @remarks
	 * A variable the document's `variables` schema refuses, or one JSON cannot
	 * hold, fails with kind `"refused"` and nothing is sent.
	 */
	readonly graphql: <A, V extends Record<string, unknown>>(
		document: GraphQLDocument<A, V>,
		variables: V,
	) => Effect.Effect<A, GitHubGraphQLError>;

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

/**
 * One call served by {@link GitHubClient.layerFixture}, as recorded in
 * {@link (GitHubFixtures:interface).requested}.
 *
 * @public
 */
export interface RecordedCall {
	/** Which client surface was called. */
	readonly kind: "request" | "requestDecoded" | "paginate" | "graphql";
	/** The route literal, or the document name for `graphql`. */
	readonly route: string;
	/** The params (or GraphQL variables) the call was made with. */
	readonly params: Record<string, unknown>;
	/** The page size asked for; paginated reads only. */
	readonly perPage?: number;
}

/**
 * A raw HTTP failure recorded for {@link GitHubClient.layerFixture}, made by
 * {@link (GitHubFixtures:class).failure}.
 *
 * @remarks
 * Branded, so a fixture's data payload that happens to have a `status` and a
 * `body` is never mistaken for a failure: only a value built by
 * `GitHubFixtures.failure` fails the call. The brand is a registered symbol
 * rather than the class identity, so a failure built by another resolved copy
 * of this package is still recognized.
 *
 * @public
 */
export class RawFailure {
	/** The HTTP status. */
	readonly status: number;
	/** The response headers, in any case. */
	readonly headers: Readonly<Record<string, string>> | undefined;
	/** The JSON body GitHub would send. */
	readonly body: unknown;

	/** @internal */
	constructor(response: {
		readonly status: number;
		readonly headers?: Readonly<Record<string, string>> | undefined;
		readonly body?: unknown;
	}) {
		this.status = response.status;
		this.headers = response.headers;
		this.body = response.body;
	}
}

/** The brand every {@link RawFailure} carries; registered, so it is shared across package copies. */
const RawFailureBrand: unique symbol = Symbol.for("@effected/github/RawFailure") as never;

Object.defineProperty(RawFailure.prototype, RawFailureBrand, { value: true });

/** Whether `value` is a {@link RawFailure}, from this copy of the package or another. */
const isRawFailure = (value: unknown): value is RawFailure =>
	typeof value === "object" && value !== null && (value as { [RawFailureBrand]?: unknown })[RawFailureBrand] === true;

/**
 * Builders for {@link (GitHubFixtures:interface)} entries.
 *
 * @public
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: deliberate — the class carries only statics and a private constructor, so it contributes no instance members to the merge; the interface (below) remains the sole shape of a GitHubFixtures value.
export class GitHubFixtures {
	private constructor() {}

	/**
	 * A raw failure: what GitHub answered, classified at call time by the same
	 * classifier the live client uses.
	 *
	 * @remarks
	 * Record it wherever a fixture accepts a `GitHubError` (`request`, and so
	 * `requestDecoded`, and `paginate`). Each call fails with
	 * `GitHubError.fromResponse(route, response, now)`, `now` read from `Clock`,
	 * so a rate-limit reset header is measured against the `TestClock`. Prefer it
	 * to a hand-built `GitHubError` when the test is about GitHub's actual
	 * response: the classification is then the package's, not the test's.
	 *
	 * Under `paginate`, a 409 is an empty list and no failure, as it is on the
	 * live client's first page, unless the read passes
	 * `firstPageConflict: "fail"` in its {@link PageOptions}.
	 *
	 * @example
	 * ```ts
	 * import { GitHubClient, GitHubFixtures } from "@effected/github";
	 *
	 * const layer = GitHubClient.layerFixture({
	 *   request: {
	 *     "POST /repos/{owner}/{repo}/releases": GitHubFixtures.failure({
	 *       status: 422,
	 *       body: {
	 *         message: "Validation Failed",
	 *         errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
	 *       },
	 *     }),
	 *   },
	 * });
	 * ```
	 */
	static readonly failure = (response: {
		readonly status: number;
		readonly headers?: Readonly<Record<string, string>> | undefined;
		readonly body?: unknown;
	}): RawFailure => new RawFailure(response);
}

/**
 * A recorded response table for {@link GitHubClient.layerFixture}.
 *
 * @public
 */
export interface GitHubFixtures {
	/**
	 * Keyed by route; the value is the `data` payload a request answers with.
	 *
	 * @remarks
	 * A recorded **`GitHubError` is the response**: the call fails with it. That
	 * is how a suite stubs a 404 (or a rate-limit, or a 422) deliberately,
	 * rather than relying on a route's absence to produce one — absence is a
	 * wiring mistake and {@link (GitHubFixtures:interface).unstubbed} treats it as
	 * such. A {@link RawFailure} from {@link (GitHubFixtures:class).failure}
	 * fails it too, classified from GitHub's raw response.
	 *
	 * A value of `undefined` counts as unstubbed, so stub a route that answers
	 * with no body (a 204) with `null`.
	 */
	readonly request?: Readonly<Record<string, unknown>> | undefined;
	/**
	 * Keyed by route; the value is the whole collection, paged on demand — or a
	 * `GitHubError` or {@link RawFailure} the paginated read fails with.
	 *
	 * @remarks
	 * A {@link RawFailure} is GitHub's answer to the first page. As in the live
	 * client, a 409 there is therefore an empty list and no failure (GitHub's
	 * answer to a commit listing on an empty repository), unless the read passes
	 * `firstPageConflict: "fail"` in its {@link PageOptions}. A recorded
	 * `GitHubError` fails the read whatever its status.
	 */
	readonly paginate?: Readonly<Record<string, ReadonlyArray<unknown> | GitHubError | RawFailure>> | undefined;
	/** Keyed by document name; the value is the raw payload to decode. */
	readonly graphql?: Readonly<Record<string, unknown>> | undefined;
	/**
	 * What a route with **no fixture entry** does. Defaults to `"die"`.
	 *
	 * @remarks
	 * A missing fixture is a **test wiring** mistake, not a condition the code
	 * under test should handle, so the default kills the fiber rather than
	 * entering the error channel — the same treatment an absent `graphql`
	 * fixture gets.
	 *
	 * Prefer `"die"` to `"fail"`: **a typed failure is only loud in code that
	 * does not catch.** Code whose methods each catch `GitHubError` and report
	 * it — a per-resource sync, say — turns a missing stub into a *different
	 * execution path* rather than a failure, and the assertions then fail for a
	 * new reason with nothing in any message naming a fixture.
	 *
	 * - `"die"` — defect naming the route. Loud in every consumer.
	 * - `"fail"` — fail with `GitHubError.notFound`. Rarely what you want, since
	 *   a recorded `GitHubError` value stubs a failure explicitly:
	 *   `{ "GET /repos/{owner}/{repo}": GitHubError.notFound("read", "repo") }`
	 *   says which route fails and why, where absence says only "unwired".
	 * - `"empty"` — serve `{}` for a request and no items for a paginated read.
	 *   For a suite whose subject is decisions rather than endpoints.
	 *
	 * `graphql` ignores this and always dies: its payload is decoded against the
	 * document's schema, so there is no empty value that would satisfy it.
	 */
	readonly unstubbed?: "die" | "fail" | "empty" | undefined;
	/** What `rateLimit` answers. */
	readonly rateLimit?: RateLimitSnapshot | undefined;
	/**
	 * What `apiVersion` answers; defaults to the live client's default,
	 * `"2026-03-10"`.
	 *
	 * @remarks
	 * Set it to drive a resource's version-dependent branch — a request body
	 * an older api-version needs — without a live client.
	 */
	readonly apiVersion?: string | undefined;
	/**
	 * Every call the fixture served, in order. Populated as the test runs.
	 *
	 * @remarks
	 * `kind` says which surface was used. A paginated read carries the
	 * `perPage` it asked for; `request` and `requestDecoded` carry the
	 * **params** they were called with, which is what lets a suite assert that a
	 * method sent the right `owner`/`repo`/body rather than only the right
	 * route. `graphql` records the document name as `route`.
	 */
	readonly requested?: Array<RecordedCall> | undefined;
}

const perPageOf = (options: PageOptions | undefined): number => options?.perPage ?? DEFAULT_PER_PAGE;

const dies = unstubbed(
	"GitHubClient.makeTest",
	"pass an override, or use GitHubClient.layerFixture for recorded responses.",
);

const DOTCOM_API_ORIGIN = originOf(DOTCOM_API_BASE_URL);

// Why a double must refuse this call, under the live client's own rules
// (`internal/confinement.ts`, then `internal/wireBody.ts`). A double has no
// configured base, so it is held to github.com's REST root, exactly as an
// unconfigured live client is. A page is sent with no body, so only the method
// of a paged route can refuse it on the wire.
const doubleRefusal = (surface: "call" | "page", route: string, params: unknown): string | undefined => {
	const record = typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
	const confined = rawRequestRefusal(expandOnDotcom, route, record, DOTCOM_API_ORIGIN);
	if (confined !== undefined) return confined;
	const request = expandOnDotcom(route, record);
	return wireRefusal(surface === "call" ? request : { method: request.method });
};

/**
 * `shape` with the live client's refusals applied in front of its four raw
 * members and of `graphql`: the token-confinement rules, and the check that the
 * request can be written for the wire. So a suite on a double sees the
 * `refused` failure production would raise. A refused call never reaches the
 * double's handler, stub, fixture or `requested` log, as a refused live call
 * never reaches the wire.
 */
const confineDouble = (shape: GitHubClientShape): GitHubClientShape => ({
	...shape,
	request: <R extends Rest.Route>(route: R, params: Rest.Params<R>) =>
		Effect.suspend(() => {
			const reason = doubleRefusal("call", route, params);
			return reason !== undefined ? Effect.fail(refusedRequest(route, reason)) : shape.request(route, params);
		}),
	requestDecoded: <A, I>(
		route: string,
		params: Record<string, unknown> & Rest.RequestExtras & { readonly baseUrl?: never },
		schema: Schema.Codec<A, I>,
	) =>
		Effect.suspend(() => {
			const reason = doubleRefusal("call", route, params);
			return reason !== undefined
				? Effect.fail(refusedRequest(route, reason))
				: shape.requestDecoded(route, params, schema);
		}),
	paginate: <R extends Rest.PaginatingRoute>(route: R, params: Rest.Params<R>, options?: PageOptions) =>
		Effect.suspend(() => {
			const reason = doubleRefusal("page", route, params);
			return reason !== undefined ? Effect.fail(refusedRequest(route, reason)) : shape.paginate(route, params, options);
		}),
	paginateStream: <R extends Rest.PaginatingRoute>(route: R, params: Rest.Params<R>, options?: PageOptions) =>
		Stream.suspend(() => {
			const reason = doubleRefusal("page", route, params);
			return reason !== undefined
				? Stream.fail(refusedRequest(route, reason))
				: shape.paginateStream(route, params, options);
		}),
	graphql: <A, V extends Record<string, unknown>>(document: GraphQLDocument<A, V>, variables: V) =>
		Effect.suspend(() => {
			const body = graphqlBody(document, variables);
			const reason = Result.isFailure(body) ? body.failure : wireRefusal({ method: "POST", body: body.success });
			return reason !== undefined
				? Effect.fail(GitHubGraphQLError.refused(document.name, reason))
				: shape.graphql(document, variables);
		}),
});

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
	 * {@link GitHubGraphQLError} of the same kind. A double has no
	 * configured base, so an absolute-URL route must name `api.github.com`.
	 *
	 * For recorded responses that page for real, use
	 * {@link GitHubClient.layerFixture}.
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

	/**
	 * A double over recorded responses that **pages them for real**.
	 *
	 * @remarks
	 * The recorded-response double in this package. It reimplements no behavior:
	 * it builds a `PageSource` over the recorded
	 * array and hands it to the same `paginate` engine the live client uses, so
	 * `perPage` and `maxPages` cannot behave differently here than in production.
	 *
	 * `fixtures.requested` is appended to as the test runs, so a suite can assert
	 * which routes were walked, with what params and at what page size.
	 *
	 * **It records every call it serves, including one that fails.** A call
	 * answered by a recorded `GitHubError` or a
	 * {@link (GitHubFixtures:class).failure} is recorded before it fails, so
	 * one fixture both records the calls and classifies a raw failure the way
	 * the live client would; there is no need to classify by hand inside a
	 * {@link GitHubClient.layerTest} handler.
	 *
	 * It refuses what the live client refuses, exactly as
	 * {@link GitHubClient.makeTest} does. A refused call fails
	 * `kind: "refused"` and is **not** recorded in `requested`: it is never
	 * served, as a refused live call never reaches the wire.
	 */
	static readonly layerFixture = (fixtures: GitHubFixtures): Layer.Layer<GitHubClient> =>
		Layer.succeed(GitHubClient, confineDouble(makeFixture(fixtures)));
}

/**
 * The api-version a client pins: the option when it is a calendar version,
 * the default when it is absent, and a defect naming the option otherwise.
 *
 * @remarks
 * A defect, not a typed failure: a malformed version is a wiring mistake no
 * caller recovers from, and every layer that builds a client would otherwise
 * widen its error channel for it. Exported for `GitHubApp`, which validates
 * eagerly at its own layer construction. Not part of the public surface.
 *
 * @internal
 */
export const resolveApiVersion = (option: string | undefined): Effect.Effect<string> =>
	option === undefined
		? Effect.succeed(DEFAULT_API_VERSION)
		: API_VERSION_PATTERN.test(option)
			? Effect.succeed(option)
			: Effect.die(
					new Error(
						`GitHubClient: the apiVersion option must be a calendar version like "${DEFAULT_API_VERSION}" (YYYY-MM-DD), got ${JSON.stringify(option)}`,
					),
				);

/**
 * Builds the live shape over a constructed transport.
 *
 * @remarks
 * Exported for `GitHubApp`, which builds clients of its own — one speaking as
 * the app (JWT), one as an installation, and one unauthenticated for the bot-user
 * lookup that rejects an app JWT. Not part of the public surface.
 *
 * @internal
 */
export const makeClientShape = (
	options: Omit<GitHubClientOptions, "token"> & { readonly token?: Redacted.Redacted<string> | undefined },
): Effect.Effect<GitHubClientShape, never, HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const apiVersion = yield* resolveApiVersion(options.apiVersion);
		const transport = yield* makeTransport({
			token: options.token,
			retry: options.retry ?? RetryPolicy.default,
			baseUrl: options.baseUrl,
			userAgent: options.userAgent,
			client: yield* HttpClient.HttpClient,
			apiVersion,
		});

		const request = Effect.fn("effected.github.GitHubClient.request")(function* <R extends Rest.Route>(
			route: R,
			params: Rest.Params<R>,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.route]: route });
			const response = yield* transport.request<Rest.Data<R>>(route, route, params as Record<string, unknown>);
			return response.data;
		}, SpanSeal.seal);

		const decodeWith =
			<A, I>(route: string, schema: Schema.Codec<A, I>) =>
			(data: unknown): Effect.Effect<A, GitHubError> =>
				Schema.decodeUnknownEffect(schema)(data).pipe(
					Effect.catchTag("SchemaError", (error) =>
						Effect.fail(GitHubError.decode(route, "response did not match its schema", error)),
					),
				);

		const requestDecoded = Effect.fn("effected.github.GitHubClient.requestDecoded")(function* <A, I>(
			route: string,
			params: Record<string, unknown> & Rest.RequestExtras & { readonly baseUrl?: never },
			schema: Schema.Codec<A, I>,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.route]: route });
			const response = yield* transport.request<unknown>(route, route, params);
			return yield* decodeWith(route, schema)(response.data);
		}, SpanSeal.seal);

		// The release-asset upload channel: the one request that leaves the API
		// host, to the upload host derived from the CONFIGURED base. It is not on
		// the public shape; `GitHubRelease.uploadAsset` reaches it through the
		// module-private carrier in `internal/uploads.ts`. The span is the
		// caller's (`GitHubRelease.uploadAsset`).
		const uploadsBaseUrl = uploadsBaseUrlFor(options.baseUrl);
		const upload = <A, I>(route: string, params: Record<string, unknown>, schema: Schema.Codec<A, I>) =>
			Effect.flatMap(transport.requestAt<unknown>(route, route, params, uploadsBaseUrl), (response) =>
				decodeWith(route, schema)(response.data),
			);

		const paginateStream = <R extends Rest.PaginatingRoute>(
			route: R,
			params: Rest.Params<R>,
			options?: PageOptions,
		): Stream.Stream<Rest.Item<R>, GitHubError> =>
			paginate<Rest.Item<R>>(
				() =>
					transport.pageSource<Rest.Item<R>>(
						route,
						route,
						{ per_page: perPageOf(options), ...(params as Record<string, unknown>) },
						options?.firstPageConflict,
					),
				options?.maxPages,
			);

		const paginateAll = Effect.fn("effected.github.GitHubClient.paginate")(function* <R extends Rest.PaginatingRoute>(
			route: R,
			params: Rest.Params<R>,
			options?: PageOptions,
		) {
			yield* Effect.annotateCurrentSpan({
				[Attr.route]: route,
				[Attr.perPage]: perPageOf(options),
				[Attr.maxPages]: options?.maxPages ?? -1,
			});
			return yield* Stream.runCollect(paginateStream(route, params, options));
		}, SpanSeal.seal);

		const graphql = Effect.fn("effected.github.GitHubClient.graphql")(function* <A, V extends Record<string, unknown>>(
			document: GraphQLDocument<A, V>,
			variables: V,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.graphqlDocument]: document.name });
			const body = graphqlBody(document, variables);
			if (Result.isFailure(body)) return yield* GitHubGraphQLError.refused(document.name, body.failure);
			const raw = yield* transport.graphql(document.name, body.success, document.headers);
			return yield* document.decode(raw).pipe(
				// Normalized at the boundary: a SchemaError never escapes into
				// application logic.
				Effect.catchTag("SchemaError", (error) =>
					Effect.fail(GitHubGraphQLError.decode(document.name, "response did not match its schema", error)),
				),
			);
		}, SpanSeal.seal);

		// Carry the upload channel on the shape, off its public type
		// (`internal/uploads.ts`).
		// The storage download rides the same way (`internal/downloads.ts`).
		return withDownload(
			withUploadChannel(
				{
					request,
					requestDecoded,
					paginate: paginateAll,
					paginateStream,
					graphql,
					rateLimit: transport.rateLimit,
					apiVersion,
				},
				{ baseUrl: options.baseUrl, upload },
			),
			(route, params, limit) => transport.download(route, route, params, limit),
		);
	});

const makeFixture = (fixtures: GitHubFixtures): GitHubClientShape => {
	const requested = fixtures.requested;
	const paginateStream = <R extends Rest.PaginatingRoute>(
		route: R,
		_params: Rest.Params<R>,
		options?: PageOptions,
	): Stream.Stream<Rest.Item<R>, GitHubError> => {
		// Record BEFORE the existence and error branches, matching every other
		// surface. Recording afterwards meant a stubbed-error or unstubbed
		// paginated read never appeared in `requested`, so a suite could not tell
		// "paginate was never called" from "paginate was called and failed" —
		// which is the one case the error-as-response fixture exists to confirm.
		const perPage = perPageOf(options);
		requested?.push({ kind: "paginate", route, params: _params as Record<string, unknown>, perPage });

		const recorded = fixtures.paginate?.[route];
		if (recorded instanceof GitHubError) return Stream.fail(recorded);
		if (isRawFailure(recorded)) {
			// A recorded failure stands for the walk's first page, so the live rule for one applies.
			return recorded.status === 409 && options?.firstPageConflict !== "fail"
				? (Stream.empty as Stream.Stream<Rest.Item<R>, GitHubError>)
				: Stream.fromEffect(failWith(route, recorded));
		}
		const items = recorded;
		if (items === undefined) {
			switch (fixtures.unstubbed ?? "die") {
				case "fail":
					return Stream.fail(GitHubError.notFound("GitHubClient.paginate", `fixture for ${route}`));
				case "empty":
					return Stream.empty as Stream.Stream<Rest.Item<R>, GitHubError>;
				default:
					return Stream.die(new Error(`GitHubClient.paginate: no fixture for ${route}`));
			}
		}
		return paginate<Rest.Item<R>>(() => fromArray(items as ReadonlyArray<Rest.Item<R>>, perPage), options?.maxPages);
	};

	// A raw failure is classified per call, against the current Clock.
	const failWith = (route: string, failure: RawFailure): Effect.Effect<never, GitHubError> =>
		Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.fail(GitHubError.fromResponse(route, failure, now)));

	// A missing fixture is wiring, not a domain condition — see `unstubbed`.
	const missing = <A>(method: string, route: string): Effect.Effect<A, GitHubError> => {
		switch (fixtures.unstubbed ?? "die") {
			case "fail":
				return Effect.fail(GitHubError.notFound(method, `fixture for ${route}`));
			case "empty":
				return Effect.succeed({} as A);
			default:
				return Effect.die(new Error(`${method}: no fixture for ${route}`));
		}
	};

	return {
		request: <R extends Rest.Route>(route: R, params: Rest.Params<R>) => {
			requested?.push({ kind: "request", route, params: params as Record<string, unknown> });
			const data = fixtures.request?.[route];
			if (data === undefined) return missing<Rest.Data<R>>("GitHubClient.request", route);
			// A recorded GitHubError IS the response: this is how a suite stubs a
			// 404 deliberately, rather than relying on a route's absence.
			if (isRawFailure(data)) return failWith(route, data);
			return data instanceof GitHubError ? Effect.fail(data) : Effect.succeed(data as Rest.Data<R>);
		},
		requestDecoded: <A, I>(route: string, params: Record<string, unknown>, schema: Schema.Codec<A, I>) => {
			requested?.push({ kind: "requestDecoded", route, params });
			const data = fixtures.request?.[route];
			if (data === undefined) return missing<A>("GitHubClient.requestDecoded", route);
			if (data instanceof GitHubError) return Effect.fail(data);
			if (isRawFailure(data)) return failWith(route, data);
			return Schema.decodeUnknownEffect(schema)(data).pipe(
				Effect.catchTag("SchemaError", (error) =>
					Effect.fail(GitHubError.decode(route, "fixture did not match its schema", error)),
				),
			);
		},
		paginate: (route, params, options) => Stream.runCollect(paginateStream(route, params, options)),
		paginateStream,
		graphql: <A, V extends Record<string, unknown>>(document: GraphQLDocument<A, V>, variables: V) => {
			requested?.push({ kind: "graphql", route: document.name, params: variables });
			const raw = fixtures.graphql?.[document.name];
			return raw === undefined
				? Effect.die(new Error(`GitHubClient.layerFixture: no graphql fixture for ${document.name}`))
				: document
						.decode(raw)
						.pipe(
							Effect.catchTag("SchemaError", (error) =>
								Effect.fail(GitHubGraphQLError.decode(document.name, "fixture did not match its schema", error)),
							),
						);
		},
		rateLimit: Effect.succeed(Option.fromUndefinedOr(fixtures.rateLimit)),
		apiVersion: fixtures.apiVersion ?? DEFAULT_API_VERSION,
	};
};
