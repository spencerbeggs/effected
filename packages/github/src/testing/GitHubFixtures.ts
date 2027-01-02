import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as GitHubClient from "../GitHubClient.js";
import * as GitHubError from "../GitHubError.js";
import * as GraphQL from "../GraphQL.js";
import { DEFAULT_API_VERSION } from "../internal/apiVersion.js";
import { confineDouble } from "../internal/clientDouble.js";
import { perPageOf } from "../internal/clientShape.js";
import { fromArray, paginate } from "../internal/paginate.js";
import type { RateLimitSnapshot } from "../internal/rateLimitSnapshot.js";
import type { PageOptions } from "../PageOptions.js";
import type * as Rest from "../Rest.js";

/**
 * One call served by {@link GitHubFixtures.layer}, as recorded in
 * {@link GitHubFixtures.(GitHubFixtures:interface).requested}.
 *
 * @public
 */
export interface RecordedCall {
	/** Which client surface was called. */
	readonly kind: "request" | "requestDecoded" | "paginate" | "graphql";
	/** The route literal, or the document name for `graphql`. */
	readonly route: string;
	/** The params the call was made with; for `graphql`, its variables as the document's schema encodes them. */
	readonly params: Record<string, unknown>;
	/** The page size asked for; paginated reads only. */
	readonly perPage?: number;
}

/**
 * A raw HTTP failure recorded for {@link GitHubFixtures.layer}, made by
 * {@link GitHubFixtures.makeRawFailure}.
 *
 * @remarks
 * Branded, so a fixture's data payload that happens to have a `status` and a
 * `body` is never mistaken for a failure: only a value built by
 * `GitHubFixtures.makeRawFailure` fails the call. The brand is a registered symbol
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

/** The brand every {@link GitHubFixtures.RawFailure} carries; registered, so it is shared across package copies. */
const RawFailureBrand: unique symbol = Symbol.for("@effected/github/RawFailure") as never;

Object.defineProperty(RawFailure.prototype, RawFailureBrand, { value: true });

/** Whether `value` is a {@link GitHubFixtures.RawFailure}, from this copy of the package or another. */
const isRawFailure = (value: unknown): value is RawFailure =>
	typeof value === "object" && value !== null && (value as { [RawFailureBrand]?: unknown })[RawFailureBrand] === true;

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
 * `firstPageConflict: "fail"` in its {@link PageOptions.PageOptions}.
 *
 * @example
 * ```ts
 * import { GitHubFixtures } from "@effected/github/testing";
 *
 * const layer = GitHubFixtures.layer({
 *   request: {
 *     "POST /repos/{owner}/{repo}/releases": GitHubFixtures.makeRawFailure({
 *       status: 422,
 *       body: {
 *         message: "Validation Failed",
 *         errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
 *       },
 *     }),
 *   },
 * });
 * ```
 *
 * @public
 */
export const makeRawFailure = (response: {
	readonly status: number;
	readonly headers?: Readonly<Record<string, string>> | undefined;
	readonly body?: unknown;
}): RawFailure => new RawFailure(response);

/**
 * A recorded response table for {@link GitHubFixtures.layer}. Write one as an
 * object literal: the class has no members and cannot be constructed.
 *
 * @public
 */
// biome-ignore lint/suspicious/noUnsafeDeclarationMerging: deliberate — the class carries only a private constructor, so it contributes no instance members to the merge; the interface (below) remains the sole shape of a GitHubFixtures value.
export class GitHubFixtures {
	private constructor() {}
}

/**
 * A recorded response table for {@link GitHubFixtures.layer}.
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
	 * wiring mistake and {@link GitHubFixtures.(GitHubFixtures:interface).unstubbed} treats it as
	 * such. A {@link GitHubFixtures.RawFailure} from {@link GitHubFixtures.makeRawFailure}
	 * fails it too, classified from GitHub's raw response.
	 *
	 * A value of `undefined` counts as unstubbed, so stub a route that answers
	 * with no body (a 204) with `null`.
	 */
	readonly request?: Readonly<Record<string, unknown>> | undefined;
	/**
	 * Keyed by route; the value is the whole collection, paged on demand — or a
	 * `GitHubError` or {@link GitHubFixtures.RawFailure} the paginated read fails with.
	 *
	 * @remarks
	 * A {@link GitHubFixtures.RawFailure} is GitHub's answer to the first page. As in the live
	 * client, a 409 there is therefore an empty list and no failure (GitHub's
	 * answer to a commit listing on an empty repository), unless the read passes
	 * `firstPageConflict: "fail"` in its {@link PageOptions.PageOptions}. A recorded
	 * `GitHubError` fails the read whatever its status.
	 */
	readonly paginate?:
		| Readonly<Record<string, ReadonlyArray<unknown> | GitHubError.GitHubError | RawFailure>>
		| undefined;
	/**
	 * Keyed by document name; the value is the raw payload to decode, or a
	 * `GraphQL.GitHubGraphQLError` the call fails with.
	 *
	 * @remarks
	 * A recorded error is the answer, as a `GitHubError` is under `request`:
	 *
	 * ```ts
	 * import { GraphQL } from "@effected/github";
	 * import { GitHubFixtures } from "@effected/github/testing";
	 *
	 * const layer = GitHubFixtures.layer({
	 *   graphql: {
	 *     ownerLogin: new GraphQL.GitHubGraphQLError({
	 *       kind: "notFound",
	 *       operation: "ownerLogin",
	 *       reason: "no such owner",
	 *       errors: [],
	 *     }),
	 *   },
	 * });
	 * ```
	 *
	 * A `GitHubError` or a {@link GitHubFixtures.RawFailure} is a REST failure and is refused
	 * here: the call dies, naming the document.
	 */
	readonly graphql?: Readonly<Record<string, unknown>> | undefined;
	/**
	 * What a route or a `graphql` document with **no fixture entry** does. Defaults to `"die"`.
	 *
	 * @remarks
	 * A missing fixture is a **test wiring** mistake, not a condition the code
	 * under test should handle, so the default kills the fiber rather than
	 * entering the error channel. A `graphql` document with no fixture is
	 * treated as a route is.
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
	 * For `graphql`, `"fail"` is a `GraphQL.GitHubGraphQLError` of kind
	 * `"notFound"`, and `"empty"` serves `{}`. As under `requestDecoded`, that
	 * `{}` is **not decoded**, so record a fixture for a document whose answer
	 * the code under test reads, a connection's pages above all.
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
	 * route. `graphql` records the document name as `route`, and its variables
	 * as the document's schema encodes them, which is what the live client
	 * sends: a `Date` is its encoded string, and a key the schema does not
	 * declare is absent.
	 */
	readonly requested?: Array<RecordedCall> | undefined;
}

/**
 * A double over recorded responses that **pages them for real**.
 *
 * @remarks
 * The recorded-response double in this package. It reimplements no behavior:
 * it builds a `PageSource` over the recorded array and hands it to the same
 * `paginate` engine the live client uses, so
 * `perPage` and `maxPages` cannot behave differently here than in production.
 *
 * `fixtures.requested` is appended to as the test runs, so a suite can assert
 * which routes were walked, with what params and at what page size.
 *
 * **It records every call it serves, including one that fails.** A call
 * answered by a recorded `GitHubError`, `GraphQL.GitHubGraphQLError` or
 * {@link GitHubFixtures.RawFailure} is recorded before it fails, so
 * one fixture both records the calls and classifies a raw failure the way
 * the live client would; there is no need to classify by hand inside a
 * `GitHubClient.layerTest` handler.
 *
 * It refuses what the live client refuses, exactly as
 * `GitHubClient.makeTest` does. A refused call fails
 * `kind: "refused"` and is **not** recorded in `requested`: it is never
 * served, as a refused live call never reaches the wire.
 *
 * @public
 */
export const layer = (fixtures: GitHubFixtures): Layer.Layer<GitHubClient.GitHubClient> =>
	Layer.succeed(GitHubClient.GitHubClient, confineDouble(makeFixture(fixtures)));

const makeFixture = (fixtures: GitHubFixtures): GitHubClient.Shape => {
	const requested = fixtures.requested;
	const paginateStream = <R extends Rest.PaginatingRoute>(
		route: R,
		_params: Rest.Params<R>,
		options?: PageOptions,
	): Stream.Stream<Rest.Item<R>, GitHubError.GitHubError> => {
		// Record BEFORE the existence and error branches, matching every other
		// surface. Recording afterwards meant a stubbed-error or unstubbed
		// paginated read never appeared in `requested`, so a suite could not tell
		// "paginate was never called" from "paginate was called and failed" —
		// which is the one case the error-as-response fixture exists to confirm.
		const perPage = perPageOf(options);
		requested?.push({ kind: "paginate", route, params: _params as Record<string, unknown>, perPage });

		const recorded = fixtures.paginate?.[route];
		if (recorded instanceof GitHubError.GitHubError) return Stream.fail(recorded);
		if (isRawFailure(recorded)) {
			// A recorded failure stands for the walk's first page, so the live rule for one applies.
			return recorded.status === 409 && options?.firstPageConflict !== "fail"
				? (Stream.empty as Stream.Stream<Rest.Item<R>, GitHubError.GitHubError>)
				: Stream.fromEffect(failWith(route, recorded));
		}
		const items = recorded;
		if (items === undefined) {
			switch (fixtures.unstubbed ?? "die") {
				case "fail":
					return Stream.fail(GitHubError.notFound("GitHubClient.paginate", `fixture for ${route}`));
				case "empty":
					return Stream.empty as Stream.Stream<Rest.Item<R>, GitHubError.GitHubError>;
				default:
					return Stream.die(new Error(`GitHubClient.paginate: no fixture for ${route}`));
			}
		}
		return paginate<Rest.Item<R>>(() => fromArray(items as ReadonlyArray<Rest.Item<R>>, perPage), options?.maxPages);
	};

	// A raw failure is classified per call, against the current Clock.
	const failWith = (route: string, failure: RawFailure): Effect.Effect<never, GitHubError.GitHubError> =>
		Effect.flatMap(Clock.currentTimeMillis, (now) => Effect.fail(GitHubError.fromResponse(route, failure, now)));

	// A missing fixture is wiring, not a domain condition — see `unstubbed`.
	const missing = <A, E>(defect: string, failure: () => E): Effect.Effect<A, E> => {
		switch (fixtures.unstubbed ?? "die") {
			case "fail":
				return Effect.fail(failure());
			case "empty":
				return Effect.succeed({} as A);
			default:
				return Effect.die(new Error(defect));
		}
	};

	const missingRoute = <A>(method: string, route: string): Effect.Effect<A, GitHubError.GitHubError> =>
		missing(`${method}: no fixture for ${route}`, () => GitHubError.notFound(method, `fixture for ${route}`));

	const missingDocument = <A>(name: string): Effect.Effect<A, GraphQL.GitHubGraphQLError> =>
		missing(
			`GitHubFixtures.layer: no graphql fixture for ${name}`,
			() =>
				new GraphQL.GitHubGraphQLError({
					kind: "notFound",
					operation: name,
					reason: `fixture for ${name} not found`,
					errors: [],
				}),
		);

	return {
		request: <R extends Rest.Route>(route: R, params: Rest.Params<R>) => {
			requested?.push({ kind: "request", route, params: params as Record<string, unknown> });
			const data = fixtures.request?.[route];
			if (data === undefined) return missingRoute<Rest.Data<R>>("GitHubClient.request", route);
			// A recorded GitHubError IS the response: this is how a suite stubs a
			// 404 deliberately, rather than relying on a route's absence.
			if (isRawFailure(data)) return failWith(route, data);
			return data instanceof GitHubError.GitHubError ? Effect.fail(data) : Effect.succeed(data as Rest.Data<R>);
		},
		requestDecoded: <A, I>(route: string, params: Record<string, unknown>, schema: Schema.Codec<A, I>) => {
			requested?.push({ kind: "requestDecoded", route, params });
			const data = fixtures.request?.[route];
			if (data === undefined) return missingRoute<A>("GitHubClient.requestDecoded", route);
			if (data instanceof GitHubError.GitHubError) return Effect.fail(data);
			if (isRawFailure(data)) return failWith(route, data);
			return Schema.decodeUnknownEffect(schema)(data).pipe(
				Effect.catchTag("SchemaError", (error) =>
					Effect.fail(GitHubError.decodeFailed(route, "fixture did not match its schema", error)),
				),
			);
		},
		paginate: (route, params, options) => Stream.runCollect(paginateStream(route, params, options)),
		paginateStream,
		graphql: <A, V extends Record<string, unknown>>(document: GraphQL.Document<A, V>, variables: V) => {
			// `confineDouble` has refused variables that do not encode, so this does not throw.
			const params = Result.getOrThrow(document.encodeVariables(variables));
			requested?.push({ kind: "graphql", route: document.name, params });
			const raw = fixtures.graphql?.[document.name];
			if (raw === undefined) return missingDocument<A>(document.name);
			if (raw instanceof GraphQL.GitHubGraphQLError) return Effect.fail(raw);
			// Wiring, like a missing fixture. A document whose schema takes anything would serve it as the answer.
			if (raw instanceof GitHubError.GitHubError || isRawFailure(raw)) {
				return Effect.die(
					new Error(
						`GitHubFixtures.layer: the graphql fixture for ${document.name} is a REST failure, which only a route takes; record a GitHubGraphQLError`,
					),
				);
			}
			return document
				.decode(raw)
				.pipe(
					Effect.catchTag("SchemaError", (error) =>
						Effect.fail(GraphQL.errorDecodeFailed(document.name, "fixture did not match its schema", error)),
					),
				);
		},
		rateLimit: Effect.succeed(Option.fromUndefinedOr(fixtures.rateLimit)),
		apiVersion: fixtures.apiVersion ?? DEFAULT_API_VERSION,
	};
};
