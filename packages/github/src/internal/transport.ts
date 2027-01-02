import * as HttpMetrics from "@effected/http/HttpMetrics";
import type * as ResponseBody from "@effected/http/ResponseBody";
import type { OctokitResponse } from "@octokit/types";
import * as ByteSize from "effect/ByteSize";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { Headers, HttpMethod } from "effect/http";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import { GitHubError, readRateLimitHeaders } from "../GitHubError.js";
import { GitHubGraphQLError } from "../GraphQL.js";
import type { RetryPolicy, RetryableFailure } from "../Resilience.js";
import { RateLimitSnapshot } from "../Resilience.js";
import type { ExpandRoute } from "./confinement.js";
import { rawRequestRefusal, refusedRequest, reservedParamReason, routeReason } from "./confinement.js";
import type { EndpointDefaults, EndpointRequest } from "./endpoint.js";
import { DEFAULT_ACCEPT, asRecord, endpoint, isPlainObject } from "./endpoint.js";
import type { GitHubTransportError, WireResponse } from "./http.js";
import { getOnce, sendOver } from "./http.js";
import { outbound, routeMethod } from "./metrics.js";
import type { PageSource } from "./paginate.js";
import { SingleAttempt } from "./singleAttempt.js";
import { Attr } from "./telemetry.js";
import { DOTCOM_API_BASE_URL, originOf } from "./uploads.js";

/**
 * The REST and GraphQL transport: route expansion, the request call, and the
 * `Link`-header page walk, over the application's `HttpClient`.
 *
 * @remarks
 * Written against the request semantics of octokit's core (`@octokit/core`,
 * `@octokit/request`, `@octokit/auth-token` and
 * `@octokit/plugin-paginate-rest`'s iterator), which this package used to run.
 * Route-keyed typing still comes from `@octokit/types`' generated `Endpoints`
 * map, which is types only. Expansion is `endpoint.ts`; the wire is
 * `http.ts`; every failed response is classified by `GitHubError.fromResponse`.
 *
 * @internal
 */

/** How a transport is built. */
export interface TransportOptions {
	/**
	 * The bearer credential. Absent means **unauthenticated**, which GitHub
	 * serves at 60 requests per hour per IP — the only call that legitimately
	 * wants it is the bot-user lookup, which rejects an app JWT.
	 */
	readonly token?: Redacted.Redacted<string> | undefined;
	readonly retry: RetryPolicy;
	readonly baseUrl?: string | undefined;
	readonly userAgent?: string | undefined;
	/** The application's client: every request goes through it. */
	readonly client: HttpClient.HttpClient;
	/** The `x-github-api-version` every request carries unless the call sets its own. */
	readonly apiVersion: string;
}

/** What a client layer holds. */
export interface Transport {
	/**
	 * One request to the configured API host: retried, classified, with its
	 * rate-limit headers recorded. Refused, with nothing sent, when `route` and
	 * `params` resolve to any other origin or carry a reserved request option.
	 */
	readonly request: <A>(
		operation: string,
		route: string,
		params: Record<string, unknown>,
	) => Effect.Effect<OctokitResponse<A>, GitHubError>;
	/**
	 * `request` against `baseUrl` instead of the configured base, confined to
	 * `baseUrl`'s origin. For the release-asset upload channel only, whose host
	 * is derived from the configured base.
	 */
	readonly requestAt: <A>(
		operation: string,
		route: string,
		params: Record<string, unknown>,
		baseUrl: string,
	) => Effect.Effect<OctokitResponse<A>, GitHubError>;
	/**
	 * The body a route redirects to: the route is asked with the token, and the address it answers without it.
	 *
	 * @remarks
	 * The address is a credential. It is in no failure, log or span: neither request is traced ({@link getOnce}). A storage failure is retryable
	 * (`kind: "transport"`, its status in the reason only), and a retry asks for a new address.
	 */
	readonly download: (
		operation: string,
		route: string,
		params: Record<string, unknown>,
		limit: ByteSize.ByteSize,
	) => Effect.Effect<Uint8Array, GitHubError | ResponseBody.HttpBodyTooLargeError>;
	/**
	 * A single-use page cursor over a paginating route, confined to the
	 * configured API host: a first page or a `Link` next page on any other
	 * origin fails the walk `refused` before it is requested.
	 */
	readonly pageSource: <A>(operation: string, route: string, params: Record<string, unknown>) => PageSource<A>;
	/**
	 * One GraphQL call: retried and classified.
	 *
	 * @remarks
	 * `headers` are the document's own, already checked by
	 * `GraphQLDocument.make` to name neither the credential nor the body's
	 * content type; the transport sets `authorization` after them regardless.
	 */
	readonly graphql: (
		operation: string,
		document: string,
		variables: Record<string, unknown>,
		headers: Readonly<Record<string, string>>,
	) => Effect.Effect<unknown, GitHubGraphQLError>;
	/** The most recent rate-limit headers seen, if any. */
	readonly rateLimit: Effect.Effect<Option.Option<RateLimitSnapshot>>;
}

/** The user agent every request names; a configured `userAgent` is prepended to it. */
const USER_AGENT = "@effected/github";

const defaultsFor = (baseUrl: string | undefined, userAgent: string | undefined): EndpointDefaults => ({
	baseUrl: baseUrl ?? DOTCOM_API_BASE_URL,
	headers: {
		accept: DEFAULT_ACCEPT,
		"user-agent": userAgent ? `${userAgent} ${USER_AGENT}` : USER_AGENT,
	},
});

const DOTCOM_DEFAULTS = defaultsFor(undefined, undefined);

/**
 * Route expansion against github.com's REST root, for the shipped doubles,
 * which have no transport of their own but must refuse exactly what an
 * unconfigured live client refuses.
 */
export const expandOnDotcom: ExpandRoute = (route, params) => endpoint(DOTCOM_DEFAULTS, route, params);

/**
 * The `authorization` header a token sends, or `undefined` for none.
 *
 * @remarks
 * The one deliberate unwrap in this package. A three-segment JWT (an App's)
 * goes as `bearer`, anything else as `token`, and a leading `token ` or
 * `bearer ` the caller wrote is dropped first: the rule `@octokit/auth-token`
 * applied, so the App path needs no separate auth strategy. An empty token is
 * unauthenticated. Nothing downstream re-exposes the value: errors, spans and
 * logs never carry a request's headers.
 */
const authorizationFor = (token: Redacted.Redacted<string> | undefined): string | undefined => {
	if (token === undefined) return undefined;
	const raw = Redacted.value(token);
	if (raw === "") return undefined;
	const bare = raw.replace(/^(token|bearer) +/i, "");
	return bare.split(/\./).length === 3 ? `bearer ${bare}` : `token ${bare}`;
};

/** What a successful or failed response carried, its body decoded by content type. */
interface Answer {
	readonly status: number;
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly data: unknown;
}

const decoder = new TextDecoder();

/**
 * A body read as `@octokit/request` read it: JSON (falling back to the text
 * when it does not parse) for a JSON media type, text for `text/*` or a UTF-8
 * charset (never for `application/octet-stream`), and an `ArrayBuffer`
 * otherwise. No content type at all reads as text.
 */
const decodeBody = (response: WireResponse): unknown => {
	const contentType = response.headers["content-type"];
	if (contentType === undefined) return decoder.decode(response.bytes);
	const [mime = "", ...parameters] = contentType.split(";");
	const type = mime.trim().toLowerCase();
	if (type === "application/json" || type === "application/graphql-response+json" || type === "application/scim+json") {
		const text = decoder.decode(response.bytes);
		try {
			return JSON.parse(text) as unknown;
		} catch {
			return text;
		}
	}
	const charset = parameters
		.map((parameter) => parameter.trim().toLowerCase())
		.find((parameter) => parameter.startsWith("charset="))
		?.slice("charset=".length)
		.replace(/^"|"$/g, "");
	if (type.startsWith("text/") || (charset === "utf-8" && type !== "application/octet-stream")) {
		return decoder.decode(response.bytes);
	}
	return response.bytes.slice().buffer;
};

/**
 * A response read into an answer, or the reason it is a failure: `304`, any
 * status of 400 or more, and a failed `HEAD`. A `204` or `205`, and a
 * successful `HEAD`, answer an empty string without reading the body.
 */
const readAnswer = (method: string, response: WireResponse): { readonly ok: boolean; readonly answer: Answer } => {
	const base = { status: response.status, url: response.url, headers: response.headers };
	const { status } = response;
	if (status === 204 || status === 205) return { ok: true, answer: { ...base, data: "" } };
	if (method === "HEAD") return { ok: status < 400, answer: { ...base, data: "" } };
	return { ok: status !== 304 && status < 400, answer: { ...base, data: decodeBody(response) } };
};

/** A failed request: an HTTP answer to classify, or no usable answer at all. */
type Failure =
	| { readonly _tag: "Answer"; readonly answer: Answer }
	| { readonly _tag: "Transport"; readonly failure: GitHubTransportError | PageUrlError }
	| { readonly _tag: "Refused"; readonly reason: string };

/** The request body as text or bytes: a plain object or array as JSON, text and bytes as they are. */
const serializeBody = (body: unknown): string | Uint8Array | undefined => {
	if (body === undefined) return undefined;
	if (isPlainObject(body) || Array.isArray(body)) return JSON.stringify(body);
	if (typeof body === "string") return body;
	if (body instanceof Uint8Array) return body;
	if (body instanceof ArrayBuffer) return new Uint8Array(body);
	if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
	throw new TypeError(`unsupported request body (${Object.prototype.toString.call(body)})`);
};

/**
 * Build a transport over the application's client.
 *
 * @remarks
 * The rate-limit cell lives here, in the closure of the layer that writes it,
 * so the writer and the reader can never see different cells.
 */
export const makeTransport = (options: TransportOptions): Effect.Effect<Transport> =>
	Effect.gen(function* () {
		const snapshot = yield* Ref.make(Option.none<RateLimitSnapshot>());
		const policy = options.retry;
		const defaults = defaultsFor(options.baseUrl, options.userAgent);
		const authorization = authorizationFor(options.token);
		const send = sendOver(options.client);

		const record = (headers: Readonly<Record<string, unknown>> | undefined): Effect.Effect<void> => {
			const parsed = readRateLimitHeaders(headers);
			return parsed === undefined ? Effect.void : Ref.set(snapshot, Option.some(RateLimitSnapshot.make(parsed)));
		};

		/**
		 * Send one expanded request with the credential and the api-version pin,
		 * and read its answer.
		 *
		 * @remarks
		 * The pin fills `x-github-api-version` only when the call did not set one;
		 * `authorization` is set last, so
		 * no call header replaces it. Every answer's rate-limit headers are
		 * recorded, a failure's included.
		 */
		const headersOf = (request: EndpointRequest): Record<string, string> => {
			const headers: Record<string, string> = {};
			for (const [name, value] of Object.entries(request.headers)) headers[name] = String(value);
			headers["x-github-api-version"] ??= options.apiVersion;
			if (authorization !== undefined) headers.authorization = authorization;
			return headers;
		};

		const exchange = (request: EndpointRequest): Effect.Effect<Answer, Failure> =>
			Effect.suspend(() => {
				const headers = headersOf(request);
				let body: string | Uint8Array | undefined;
				try {
					body = serializeBody(request.body);
				} catch (error) {
					return Effect.fail<Failure>({ _tag: "Refused", reason: String((error as Error).message) });
				}
				const method = request.method;
				if (!HttpMethod.isHttpMethod(method)) {
					return Effect.fail<Failure>({
						_tag: "Refused",
						reason: `unsupported request method ${JSON.stringify(method)}`,
					});
				}
				return send({ method, url: request.url, headers, body }).pipe(
					Effect.mapError((failure): Failure => ({ _tag: "Transport", failure })),
					Effect.flatMap((response) => {
						const { ok, answer } = readAnswer(method, response);
						return Effect.andThen(
							record(answer.headers),
							ok ? Effect.succeed(answer) : Effect.fail<Failure>({ _tag: "Answer", answer }),
						);
					}),
				);
			});

		/** A REST failure as a `GitHubError`: an answer through the shared classifier, the rest by kind. */
		const restError =
			(operation: string) =>
			(failure: Failure): Effect.Effect<never, GitHubError> => {
				switch (failure._tag) {
					case "Refused":
						return Effect.fail(refusedRequest(operation, failure.reason));
					case "Transport":
						return Effect.fail(
							new GitHubError({
								kind: "transport",
								operation,
								reason: failure.failure.message,
								cause: failure.failure,
							}),
						);
					case "Answer":
						return Effect.flatMap(Clock.currentTimeMillis, (now) =>
							Effect.fail(
								GitHubError.fromResponse(
									operation,
									{ status: failure.answer.status, headers: failure.answer.headers, body: failure.answer.data },
									now,
								),
							),
						);
				}
			};

		const withRetry = <A, E extends RetryableFailure>(
			operation: string,
			method: string,
			effect: Effect.Effect<A, E>,
		): Effect.Effect<A, E> =>
			Effect.flatMap(SingleAttempt, (once) =>
				once
					? effect
					: // Each run after the first is a retry this client performs.
						HttpMetrics.countRetries(outbound, method, effect, (counted) =>
							counted.pipe(
								Effect.tapError((error) =>
									policy.retries(error)
										? Effect.logDebug("github.retry").pipe(Effect.annotateLogs({ [Attr.operation]: operation }))
										: Effect.void,
								),
								Effect.retry(policy.schedule<E>()),
							),
						),
			);

		const apiOrigin = originOf(defaults.baseUrl);

		// The confinement rules live in `confinement.ts`, shared with the shipped
		// doubles; this transport supplies its own route expansion.
		const expand = (route: string, params: Record<string, unknown>): EndpointRequest =>
			endpoint(defaults, route, params);

		const sendRoute = <A>(operation: string, route: string, params: Record<string, unknown>) =>
			withRetry(
				operation,
				routeMethod(route),
				Effect.suspend(() => exchange(expand(route, params))).pipe(
					Effect.map((answer) => answer as unknown as OctokitResponse<A>),
					Effect.catch(restError(operation)),
				),
			);

		const request = <A>(operation: string, route: string, params: Record<string, unknown>) =>
			Effect.suspend(() => {
				const reason = rawRequestRefusal(expand, route, params, apiOrigin);
				return reason !== undefined
					? Effect.fail(refusedRequest(operation, reason))
					: sendRoute<A>(operation, route, params);
			});

		const requestAt = <A>(operation: string, route: string, params: Record<string, unknown>, baseUrl: string) =>
			Effect.suspend(() => {
				const target = { ...params, baseUrl };
				// Reserved keys are checked on the CALLER's params, before `baseUrl` is added.
				const reason = reservedParamReason(params) ?? routeReason(expand, route, target, originOf(baseUrl));
				return reason !== undefined
					? Effect.fail(refusedRequest(operation, reason))
					: sendRoute<A>(operation, route, target);
			});

		const get = getOnce(options.client);

		/**
		 * The storage address a route redirects to. Every other answer is a failure.
		 *
		 * GitHub also redirects within its API, for a repository that was renamed or transferred. That hop takes the
		 * token, as it does for every other request here. It is told apart by the API's base URL and not its origin
		 * alone, because an Enterprise Server can host storage itself.
		 */
		const redirectOf = (
			operation: string,
			request: EndpointRequest,
			hops: number,
		): Effect.Effect<string, Failure | GitHubError> =>
			get(request.url, headersOf(request), {
				limitOf: (status) => (status >= 400 ? ERROR_BODY_LIMIT : undefined),
				ambientHeaders: true,
			}).pipe(
				Effect.mapError((failure): Failure => ({ _tag: "Transport", failure })),
				Effect.flatMap((response): Effect.Effect<string, Failure | GitHubError> => {
					// The answer of whatever host the client went to is not GitHub's, so nothing of it is read.
					if (response.followed || response.status < 300) return Effect.fail(refusedRequest(operation, FOLLOWED));
					return Effect.andThen(
						record(response.headers),
						Effect.suspend((): Effect.Effect<string, Failure | GitHubError> => {
							if (response.status >= 400) {
								return Effect.fail({ _tag: "Answer", answer: readAnswer("GET", response).answer });
							}
							const location = response.headers.location;
							if (location !== undefined && isUnder(defaults.baseUrl, location)) {
								return hops === 0
									? Effect.fail(refusedRequest(operation, "the API answered too many redirects"))
									: redirectOf(operation, { ...request, url: location }, hops - 1);
							}
							const address = storageAddress(location);
							return address === undefined
								? Effect.fail(GitHubError.decode(operation, "the redirect to storage names no https address"))
								: Effect.succeed(address);
						}),
					);
				}),
			);

		const download = (
			operation: string,
			route: string,
			params: Record<string, unknown>,
			limit: ByteSize.ByteSize,
		): Effect.Effect<Uint8Array, GitHubError | ResponseBody.HttpBodyTooLargeError> =>
			Effect.suspend(() => {
				const reason = rawRequestRefusal(expand, route, params, apiOrigin);
				if (reason !== undefined) return Effect.fail(refusedRequest(operation, reason));
				const request = expand(route, params);
				const userAgent = { "user-agent": String(defaults.headers["user-agent"]) };
				const located = redirectOf(operation, request, MAX_API_REDIRECTS).pipe(
					Effect.catch((failure) =>
						failure._tag === "GitHubError" ? Effect.fail(failure) : restError(operation)(failure),
					),
				);
				const attempt = Effect.flatMap(located, (address) =>
					get(address, userAgent, {
						limitOf: (status) => (isOk(status) ? limit : undefined),
						ambientHeaders: false,
					}).pipe(
						Effect.mapError((failure) => storageFailure(operation, failure.message, failure)),
						Effect.filterOrFail(
							(response) => isOk(response.status),
							(response) => storageFailure(operation, `the storage host answered ${response.status}`),
						),
					),
				);
				// An oversized body is an answer here, so it is never tried again.
				return Effect.flatMap(withRetry(operation, routeMethod(route), attempt), (response) =>
					response.oversize === undefined ? Effect.succeed(response.bytes) : Effect.fail(response.oversize),
				);
			});

		const pageSource = <A>(operation: string, route: string, params: Record<string, unknown>): PageSource<A> => {
			// The walk `@octokit/plugin-paginate-rest`'s iterator made, and the one
			// engine for every live list read. The first page is the expanded
			// route; each next page is the `Link` header's `rel="next"` target,
			// sent with the first page's method and headers. Three response shapes
			// are normalised to the inner array: the search-shaped
			// `{ total_count, items }` envelopes and their kin, and a comparison's
			// `{ total_commits, commits }`, which carries no `Link` and continues by
			// page number on the response's own URL. A 409 (GitHub's answer to a
			// commit listing on an empty repository) ends the walk with an empty
			// page.
			//
			// The cursor advances only on a SUCCESSFUL page, so retrying `next`
			// re-requests the same page rather than skipping it. Every page, the
			// first included, is refused before it is sent when it is not on the
			// configured origin: a `Link` names an absolute URL, and following one
			// elsewhere would send the token there.
			const reason = rawRequestRefusal(expand, route, params, apiOrigin);
			if (reason !== undefined) return { next: Effect.fail(refusedRequest(operation, reason)) };
			const first = expand(route, params);
			const method = routeMethod(route);
			let url: string | undefined = first.url;
			const page = (target: string): Effect.Effect<Option.Option<ReadonlyArray<A>>, GitHubError> => {
				const origin = originOf(target);
				if (origin !== apiOrigin) {
					return Effect.fail(
						refusedRequest(
							operation,
							`a next page is on ${origin ?? "a URL that does not parse"}, not the configured host ${apiOrigin ?? "(none)"}; refusing to send the token there`,
						),
					);
				}
				return exchange({ method: first.method, url: target, headers: first.headers }).pipe(
					Effect.flatMap((answer) =>
						Effect.try({
							try: () => {
								const data = normalizePage(answer.data);
								url = nextPageUrl(answer, defaults.baseUrl);
								return data;
							},
							catch: (error): Failure => ({ _tag: "Transport", failure: new PageUrlError(error) }),
						}),
					),
					Effect.flatMap((data) =>
						// Read as an empty page, it would say that there is nothing, which GitHub did not.
						Array.isArray(data)
							? Effect.succeed(Option.some(data as ReadonlyArray<A>))
							: Effect.fail(GitHubError.decode(operation, "the page is not a list")),
					),
					Effect.catch((failure) => {
						if (failure._tag === "GitHubError") return Effect.fail(failure);
						if (failure._tag === "Answer" && failure.answer.status === 409) {
							url = undefined;
							return Effect.succeed(Option.some<ReadonlyArray<A>>([]));
						}
						return restError(operation)(failure);
					}),
				);
			};
			return {
				next: Effect.suspend(() =>
					url === undefined || url === ""
						? Effect.succeed(Option.none<ReadonlyArray<A>>())
						: withRetry(operation, method, page(url)),
				),
			};
		};

		const graphqlUrl = graphqlEndpoint(options.baseUrl);
		const graphql = (
			operation: string,
			document: string,
			variables: Record<string, unknown>,
			headers: Readonly<Record<string, string>>,
		) =>
			withRetry(
				operation,
				"POST",
				Effect.suspend(() =>
					exchange(
						endpoint(defaults, "POST /graphql", {
							...(graphqlUrl !== undefined ? { url: graphqlUrl } : {}),
							...(Object.keys(headers).length > 0 ? { headers: { ...headers } } : {}),
							// The document and its variables ride as `data`, the whole body, and
							// nowhere else: no variable is ever read as a request option. (A
							// variable named `baseUrl` once sent the authenticated call, token
							// attached, to that host, through octokit's own `graphql`.)
							data: Object.keys(variables).length > 0 ? { query: document, variables } : { query: document },
						}),
					),
				).pipe(
					Effect.flatMap((answer) => readGraphQLAnswer(answer)),
					Effect.catch((failure) =>
						failure._tag === "Refused"
							? Effect.fail(GitHubGraphQLError.refused(operation, failure.reason))
							: Effect.flatMap(Clock.currentTimeMillis, (now) =>
									Effect.fail(GitHubGraphQLError.fromThrowable(operation, graphqlThrowable(failure), now)),
								),
					),
				),
			);

		return { request, requestAt, download, pageSource, graphql, rateLimit: Ref.get(snapshot) };
	});

/**
 * A page's items: the array itself, or the array an envelope carries. A
 * comparison has its files beside its `commits`, so those go by name, and an
 * envelope with several arrays yields its first key once the count fields are
 * set aside. An empty body, or an envelope of counts alone, is an empty page.
 * Anything else is answered as it is, for the caller to refuse.
 */
const normalizePage = (data: unknown): unknown => {
	if (data === "") return [];
	if (typeof data !== "object" || data === null || Array.isArray(data)) return data;
	const record = data as Record<string, unknown>;
	if ("total_commits" in record) return record.commits ?? [];
	const arrays = Object.values(record).filter(Array.isArray);
	if (arrays.length === 1) return arrays[0];
	if (!("total_count" in record)) return data;
	const [namespace] = Object.keys(record).filter(
		(key) => !["incomplete_results", "repository_selection", "total_count"].includes(key),
	);
	return namespace === undefined ? [] : record[namespace];
};

/**
 * The next page's URL, or `undefined` at the end: the `Link` header's
 * `rel="next"` target (a relative one under the configured base), else, for
 * a comparison, the response's own URL at the next page while the commits
 * seen are fewer than its `total_commits`.
 */
const nextPageUrl = (answer: Answer, baseUrl: string): string | undefined => {
	const link = Headers.parseLink(answer.headers.link ?? "").find((entry) => entry.rel.includes("next"));
	if (link !== undefined && link.target !== "") return /^http/.test(link.target) ? link.target : baseUrl + link.target;
	const original = answer.data;
	if (typeof original !== "object" || original === null || !("total_commits" in original)) return undefined;
	const totalCommits = Number((original as { total_commits: unknown }).total_commits);
	const parsed = new URL(answer.url);
	const page = Number.parseInt(parsed.searchParams.get("page") ?? "1", 10);
	const perPage = Number.parseInt(parsed.searchParams.get("per_page") ?? "250", 10);
	if (page * perPage >= totalCommits) return undefined;
	parsed.searchParams.set("page", String(page + 1));
	return parsed.toString();
};

/** A comparison page whose own URL does not parse, so its continuation cannot be built. */
class PageUrlError extends Error {
	constructor(cause: unknown) {
		super(`a page's continuation URL could not be built (${cause instanceof Error ? cause.name : "unknown"})`);
		this.name = "PageUrlError";
	}
}

/**
 * The GraphQL endpoint for a GitHub Enterprise Server base URL, or `undefined`
 * for the route's own `/graphql` under the configured base.
 *
 * @remarks
 * GHES serves REST under `/api/v3` and GraphQL under `/api/graphql`, so
 * `<base>/graphql` would miss it. This is the rewrite `@octokit/graphql`
 * applied. The result is derived from the configured base alone, so it never
 * names another host.
 */
const graphqlEndpoint = (baseUrl: string | undefined): string | undefined =>
	baseUrl !== undefined && GHES_V3_SUFFIX.test(baseUrl) ? baseUrl.replace(GHES_V3_SUFFIX, "/api/graphql") : undefined;

const GHES_V3_SUFFIX = /\/api\/v3\/?$/;

/**
 * The `data` of a GraphQL answer, or a failure carrying its `errors`.
 *
 * @remarks
 * GitHub answers a GraphQL failure with HTTP 200 and an `errors` array.
 */
const readGraphQLAnswer = (answer: Answer): Effect.Effect<unknown, Failure> => {
	const body = asRecord(answer.data) ?? {};
	return body.errors !== undefined ? Effect.fail({ _tag: "Answer", answer }) : Effect.succeed(body.data);
};

/**
 * What `GitHubGraphQLError.fromThrowable` reads off a failed GraphQL call:
 * its `status` (absent for a 200 with `errors` and for a transport failure),
 * its `errors`, its response headers and a message.
 *
 * @remarks
 * A 200 whose body carries `errors` reads as the throw `@octokit/graphql`'s
 * `GraphqlResponseError` made; a failed status reads with GitHub's `message`
 * (or `HTTP <status>`), as `GitHubError.fromResponse` reads a REST failure. A
 * transport failure is kept as it is: it is credential-free by construction.
 */
const graphqlThrowable = (failure: Exclude<Failure, { readonly _tag: "Refused" }>): unknown => {
	switch (failure._tag) {
		case "Transport":
			return failure.failure;
		case "Answer": {
			const { answer } = failure;
			const body = asRecord(answer.data) ?? {};
			if (answer.status < 300 && body.errors !== undefined) {
				const errors = Array.isArray(body.errors) ? body.errors : [];
				const messages = errors.map((entry: unknown) => {
					const message = asRecord(entry)?.message;
					return ` - ${typeof message === "string" ? message : String(entry)}`;
				});
				return Object.assign(new Error(`Request failed due to following response errors:\n${messages.join("\n")}`), {
					name: "GraphqlResponseError",
					errors: body.errors,
					headers: answer.headers,
				});
			}
			return Object.assign(new Error(typeof body.message === "string" ? body.message : `HTTP ${answer.status}`), {
				name: "GitHubResponseError",
				status: answer.status,
				response: { url: answer.url, headers: answer.headers },
			});
		}
	}
};

/** The most of a refusal's body worth reading for its message. */
const ERROR_BODY_LIMIT = ByteSize.fromInputUnsafe("1 MiB");

const MAX_API_REDIRECTS = 5;

const FOLLOWED = "no redirect to storage was answered; provide an HttpClient that does not follow redirects itself";

/** Whether `url` is under the API's base URL, by origin and whole path segments. */
const isUnder = (baseUrl: string, url: string): boolean => {
	if (!URL.canParse(url)) return false;
	const base = new URL(baseUrl);
	const target = new URL(url);
	return target.origin === base.origin && target.pathname.startsWith(`${base.pathname.replace(/\/+$/, "")}/`);
};

const isOk = (status: number): boolean => status >= 200 && status < 300;

/** A redirect's target when it is an absolute https URL. */
const storageAddress = (location: string | undefined): string | undefined => {
	if (location === undefined || !URL.canParse(location)) return undefined;
	return new URL(location).protocol === "https:" ? location : undefined;
};

/** Retryable, and without a `status`, which would read as GitHub's own answer. */
const storageFailure = (operation: string, reason: string, cause?: GitHubTransportError): GitHubError =>
	new GitHubError({ kind: "transport", operation, reason, ...(cause === undefined ? {} : { cause }) });
