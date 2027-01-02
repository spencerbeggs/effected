import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import type * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { GitHubClientOptions, GitHubClientShape } from "../GitHubClient.js";
import type * as GraphQL from "../GraphQL.js";
import type { PageOptions } from "../PageOptions.js";
import type * as Rest from "../Rest.js";
import { RetryPolicy } from "../RetryPolicy.js";
import { API_VERSION_PATTERN, DEFAULT_API_VERSION } from "./apiVersion.js";
import { withDownload } from "./downloads.js";
import * as GitHubError from "./githubError.js";
import * as GraphQLError from "./graphqlError.js";
import { paginate } from "./paginate.js";
import { Attr } from "./telemetry.js";
import { makeTransport } from "./transport.js";
import { uploadsBaseUrlFor, withUploadChannel } from "./uploads.js";
import { graphqlBody } from "./wireBody.js";

/** GitHub's own maximum page size, and the default this package requests. */
const DEFAULT_PER_PAGE = 100;

/**
 * The page size a paginated read asks for.
 *
 * @internal
 */
export const perPageOf = (options: PageOptions | undefined): number => options?.perPage ?? DEFAULT_PER_PAGE;

/**
 * The api-version a client pins: the option when it is a calendar version,
 * the default when it is absent, and a defect naming the option otherwise.
 *
 * @remarks
 * A defect, not a typed failure: a malformed version is a wiring mistake no
 * caller recovers from, and every layer that builds a client would otherwise
 * widen its error channel for it. `GitHubApp` calls it on its own
 * too, to validate eagerly at its own layer construction.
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
 * The live layers of `GitHubClient` use it, and so does `GitHubApp`, which
 * builds clients of its own — one speaking as the app (JWT), one as an
 * installation, and one unauthenticated for the bot-user lookup that rejects an
 * app JWT.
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
			(data: unknown): Effect.Effect<A, GitHubError.GitHubError> =>
				Schema.decodeUnknownEffect(schema)(data).pipe(
					Effect.catchTag("SchemaError", (error) =>
						Effect.fail(GitHubError.decodeFailed(route, "response did not match its schema", error)),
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
		): Stream.Stream<Rest.Item<R>, GitHubError.GitHubError> =>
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
			document: GraphQL.Document<A, V>,
			variables: V,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.graphqlDocument]: document.name });
			const body = graphqlBody(document, variables);
			if (Result.isFailure(body)) return yield* GraphQLError.refused(document.name, body.failure);
			const raw = yield* transport.graphql(document.name, body.success, document.headers);
			return yield* document.decode(raw).pipe(
				// Normalized at the boundary: a SchemaError never escapes into
				// application logic.
				Effect.catchTag("SchemaError", (error) =>
					Effect.fail(GraphQLError.decodeFailed(document.name, "response did not match its schema", error)),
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
