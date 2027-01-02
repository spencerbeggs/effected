import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import type * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { GitHubClientShape } from "../GitHubClient.js";
import type { GraphQLDocument } from "../GraphQL.js";
import type { PageOptions } from "../PageOptions.js";
import type * as Rest from "../Rest.js";
import { rawRequestRefusal, refusedRequest } from "./confinement.js";
import { GitHubGraphQLError } from "./graphqlError.js";
import { expandOnDotcom } from "./transport.js";
import { DOTCOM_API_BASE_URL, originOf } from "./uploads.js";
import { graphqlBody, wireRefusal } from "./wireBody.js";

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
 *
 * @internal
 */
export const confineDouble = (shape: GitHubClientShape): GitHubClientShape => ({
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
