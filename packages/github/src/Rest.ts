import type { Endpoints, RequestHeaders } from "@octokit/types";
import * as Schema from "effect/Schema";
import type { PaginatingRouteNamespaces } from "./internal/paginatingRoutes.js";

/**
 * Every REST route GitHub documents, as a `"<METHOD> <path>"` literal — for
 * example `"GET /repos/{owner}/{repo}"`.
 *
 * @remarks
 * This is the key the whole typed surface turns on. `@octokit/types` generates
 * the `Endpoints` map from GitHub's own OpenAPI description, so a route literal
 * carries both its parameter shape and its response shape with it, and neither
 * a caller nor an implementation ever has to name a payload type by hand.
 *
 * The generated map is **types only** — `@octokit/types` ships no JavaScript at
 * all — so leaning on it costs zero runtime bytes.
 *
 * @public
 */
export type Route = keyof Endpoints;

/**
 * Transport knobs any route accepts, narrowed to the two this package allows.
 *
 * @remarks
 * `@octokit/types`' own `RequestParameters` carries an `[parameter: string]: unknown`
 * index signature, so intersecting it would silently accept every misspelled
 * parameter. These two are the ones callers need: `headers` for a release
 * asset's `content-type` and the attestations API version pin, and
 * `mediaType.format` for raw content reads. Everything else a caller might
 * reach for is a real endpoint parameter and is already typed.
 *
 * There is no knob that moves a request: **a client's token only ever goes to
 * the host it was configured with.** The transport reads `baseUrl` and `url`
 * off the flat parameters as the request's host, so the raw surface refuses either
 * name, and an absolute-URL route, with a `refused` `GitHubError` and nothing
 * sent. A request to another GitHub host is a second client configured for it.
 *
 * @public
 */
export interface RequestExtras {
	/** Extra request headers. Keys must be lowercase. */
	readonly headers?: RequestHeaders;
	/** Media-type negotiation, e.g. `{ format: "raw" }`. */
	readonly mediaType?: { readonly format?: string };
}

/**
 * The parameters `Route` accepts — path, query and body parameters from
 * GitHub's OpenAPI description, plus the extras below.
 *
 * @remarks
 * `baseUrl` is typed `never`, so passing one is a compile error: the request
 * goes to the client's configured host and nowhere else. One that arrives
 * through a cast is refused at runtime.
 *
 * @public
 */
export type Params<R extends Route> = Endpoints[R]["parameters"] & RequestExtras & { readonly baseUrl?: never };

/**
 * The full response `Route` returns, including `status`, `headers` and `data`.
 *
 * @public
 */
export type Response<R extends Route> = Endpoints[R]["response"];

/**
 * The `data` payload `Route` returns.
 *
 * @remarks
 * A route GitHub answers with no body, a `204` such as a delete, is described upstream as `never`. It is `void`
 * here: the request does succeed, with nothing to read, and `never` would type the call as one that cannot return.
 *
 * @public
 */
export type Data<R extends Route> = [Endpoints[R]["response"]["data"]] extends [never]
	? void
	: Endpoints[R]["response"]["data"];

/**
 * The subset of routes that paginate.
 *
 * @remarks
 * Handing a non-paginating route to a paginating call is a **compile** error.
 *
 * The set is generated from GitHub's OpenAPI description into
 * `RestPaginatingRouteNamespaces`, and intersected with `Rest.Route`, so a
 * route the installed `@octokit/types` no longer indexes cannot survive here.
 *
 * @public
 */
export type PaginatingRoute = keyof PaginatingRouteNamespaces & Route;

/**
 * One element of a paginating route's collection.
 *
 * @remarks
 * For a route whose response body is the array itself, its element; for one
 * whose array sits in an envelope (search results under `items`, installation
 * repositories under `repositories`, and their kin), the element of that inner
 * array, which is
 * what a paginated read returns: the transport normalizes those envelopes to
 * the inner array at runtime, and this mirrors it at the type level.
 *
 * @public
 */
export type Item<R extends PaginatingRoute> = [PaginatingRouteNamespaces[R]] extends [null]
	? Extract<Endpoints[R]["response"]["data"], ReadonlyArray<unknown>>[number]
	: PaginatingRouteNamespaces[R] extends keyof Endpoints[R]["response"]["data"]
		? Extract<Endpoints[R]["response"]["data"][PaginatingRouteNamespaces[R]], ReadonlyArray<unknown>>[number]
		: never;

/**
 * How far a paginated read should go.
 *
 * @remarks
 * `perPage` and `maxPages` are honored by every paginating method in this package. Unset,
 * a read requests 100-item pages and walks until GitHub stops.
 *
 * `perPage` is **validated, not clamped**: GitHub caps a page at 100 and
 * silently ignores anything larger, so a caller asking for 250 has a bug whose
 * arithmetic is already wrong. Failing at the boundary is cheaper than
 * discovering it in production.
 *
 * @public
 */
export class PageOptions extends Schema.Class<PageOptions>("PageOptions")({
	/** Items requested per page. GitHub's ceiling is 100. */
	perPage: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
	/** Stop after this many pages. Absent means "until GitHub stops". */
	maxPages: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
	/**
	 * What a 409 on the first page means: `"empty"`, the default, reads it as an
	 * empty list, and `"fail"` fails the read with it.
	 *
	 * @remarks
	 * A 409 is how GitHub answers a commit listing on an empty repository, so
	 * most callers want `"empty"`. The default holds on **every** route, whatever
	 * the 409 was about. Pass `"fail"` when the caller must not read "I do not
	 * know" as "there are none": a raw `client.paginate` of an attestation route
	 * answers an empty list on a 409 unless it asks for `"fail"`, which
	 * `Attestation.listForSubject` does.
	 *
	 * A 409 on any later page fails the read either way. `client.paginate` and
	 * `client.paginateStream` read this field, and so does a service's list that
	 * passes its `page` to them. A GraphQL connection walk and
	 * `GitHubCommit.changedFiles` do not: there a 409 always fails.
	 */
	firstPageConflict: Schema.optionalKey(Schema.Literals(["empty", "fail"])),
}) {
	/** Reads every page, 100 at a time — GitHub's maximum page size. */
	static readonly all: PageOptions = PageOptions.make({ perPage: 100 });

	/**
	 * Reads at most one page of `perPage` items.
	 *
	 * @remarks
	 * The shape a "is there any?" or "give me the newest few" read wants, where
	 * walking every page is waste.
	 */
	static first(perPage: number): PageOptions {
		return PageOptions.make({ perPage, maxPages: 1 });
	}
}
