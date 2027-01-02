import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { GitHubClientShape } from "./GitHubClient.js";
import { retryAfterMillisFrom, saysTooOften } from "./internal/headers.js";
import type { PageSource } from "./internal/paginate.js";
import { paginate } from "./internal/paginate.js";
import { scrubThrowable } from "./internal/scrub.js";
import type { PageOptions } from "./Rest.js";

/**
 * One entry from a GraphQL response's `errors` array.
 *
 * @public
 */
export class GraphQLErrorEntry extends Schema.Class<GraphQLErrorEntry>("GraphQLErrorEntry")({
	/** GitHub's prose. */
	message: Schema.String,
	/** GitHub's own classification, e.g. `"NOT_FOUND"` or `"FORBIDDEN"`. */
	type: Schema.optionalKey(Schema.String),
	/**
	 * Where in the response the entry applies: field names (aliases, when the
	 * document aliases) and list indexes, outermost first.
	 *
	 * @remarks
	 * This is what tells a batched document which aliased lookup GitHub could
	 * not resolve: a missing pull request in a batch reports
	 * `["repo__0", "pull__42"]`, a missing repository `["repo__0"]`.
	 */
	path: Schema.optionalKey(Schema.Array(Schema.Union([Schema.String, Schema.Number]))),
}) {}

/**
 * A GraphQL call failed.
 *
 * @remarks
 * Separate from `GitHubError` because GraphQL genuinely answers differently:
 * a 200 response can still carry failures, and it carries a **list** of them.
 * `errors` carries every entry GitHub reported, in order.
 *
 * @public
 */
export class GitHubGraphQLError extends Schema.TaggedError<GitHubGraphQLError>()("GitHubGraphQLError", {
	/**
	 * Structural routing, mirroring `GitHubError`'s.
	 *
	 * @remarks
	 * `"alreadyExists"` exists here for the same reason it exists on the REST
	 * error: it lets a caller make a create idempotent without lowercasing the
	 * message and grepping it. `"refused"` is a check in this package, not GitHub:
	 * the document's schema refuses a variable, or a variable holds a value JSON
	 * cannot, and the document was not sent.
	 * `"decode"` is an answer this package could not read or trust: one outside
	 * the document's schema, or a page cursor that would repeat the walk.
	 */
	kind: Schema.Literals([
		"alreadyExists",
		"notFound",
		"rejected",
		"refused",
		"unauthorized",
		"rateLimited",
		"transport",
		"decode",
	]),
	/** The document's name, e.g. `"linkedIssues"` — never the literal `"graphql"`. */
	operation: Schema.String,
	/** Human-readable cause, for logs. */
	reason: Schema.String,
	/** Everything GitHub reported, in order. */
	errors: Schema.Array(GraphQLErrorEntry),
	/** A server-advised delay in milliseconds, read only by the retry schedule. */
	retryAfterMillis: Schema.optionalKey(Schema.Int),
	/** The underlying throwable, when one exists. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `${this.operation} failed: ${this.reason}`;
	}

	/** Whether retrying could plausibly succeed. Derived, like the REST error's. */
	get retryable(): boolean {
		return this.kind === "transport" || this.kind === "rateLimited";
	}

	/**
	 * A check in this package refused the call, and the document was not sent. Never retried.
	 *
	 * @remarks
	 * A GitHub App client renews a spent token before the call reaches this check, and a failed renewal is
	 * reported in its own kind instead.
	 */
	static refused(operation: string, reason: string): GitHubGraphQLError {
		return new GitHubGraphQLError({ kind: "refused", operation, reason, errors: [] });
	}

	/** An answer arrived that could not be read or trusted, such as one outside the document's schema. */
	static decode(operation: string, reason: string, cause?: unknown): GitHubGraphQLError {
		return new GitHubGraphQLError({
			kind: "decode",
			operation,
			reason,
			errors: [],
			...(cause !== undefined ? { cause } : {}),
		});
	}

	/**
	 * Classify a failed GraphQL call, read structurally.
	 *
	 * @remarks
	 * Two failures arrive here: an HTTP 200 whose body carries `errors` (read
	 * from an `errors` field, with `headers`), and a failed status (a numeric
	 * `status`, with `response.headers`). A value with neither, such as the
	 * transport's own failure, classifies as `transport`. The client's transport
	 * calls this for every failed GraphQL call; it is structural so a consumer
	 * can classify a GraphQL answer it fetched itself the same way.
	 *
	 * The kept `cause` is a credential-free copy (`internal/scrub.ts`): a
	 * request or response body, GraphQL variables and any partial `data` are
	 * dropped, and every credential-bearing header reads `REDACTED`.
	 */
	static fromThrowable(operation: string, error: unknown, nowMillis: number): GitHubGraphQLError {
		// The error `JSON.parse` throws quotes the answer it refused, so its message and the kept cause are a copy's.
		// The copy has no other field: the status, headers and entries are read off the original.
		const source = error instanceof SyntaxError ? HttpRedaction.cause(error) : error;
		const record = asRecord(error);
		const message = asRecord(source)?.message;
		const status = typeof record?.status === "number" ? record.status : undefined;
		const headers = asRecord(record?.headers) ?? asRecord(asRecord(record?.response)?.headers);
		const entries = readEntries(record?.errors);
		const reason =
			entries.length > 0
				? entries.map((entry) => entry.message).join("; ")
				: typeof message === "string"
					? message
					: String(source);
		const retryAfterMillis = retryAfterMillisFrom(headers, nowMillis);
		return new GitHubGraphQLError({
			kind: classify(status, entries, reason, saysTooOften(headers, retryAfterMillis)),
			operation,
			reason,
			errors: entries,
			...(retryAfterMillis !== undefined ? { retryAfterMillis } : {}),
			// Read above off the original; only a redacted copy is kept.
			cause: scrubThrowable(source),
		});
	}
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

const readEntries = (value: unknown): ReadonlyArray<GraphQLErrorEntry> => {
	if (!Array.isArray(value)) return [];
	const entries: Array<GraphQLErrorEntry> = [];
	for (const raw of value) {
		const record = asRecord(raw);
		if (record === undefined) continue;
		const message = typeof record.message === "string" ? record.message : String(raw);
		const type = typeof record.type === "string" ? record.type : undefined;
		const path = Array.isArray(record.path)
			? record.path.filter((step): step is string | number => typeof step === "string" || typeof step === "number")
			: undefined;
		entries.push(
			GraphQLErrorEntry.make({
				message,
				...(type !== undefined ? { type } : {}),
				...(path !== undefined ? { path } : {}),
			}),
		);
	}
	return entries;
};

const classify = (
	status: number | undefined,
	entries: ReadonlyArray<GraphQLErrorEntry>,
	reason: string,
	tooOften: boolean,
): GitHubGraphQLError["kind"] => {
	const lowered = reason.toLowerCase();
	if (
		lowered.includes("already exists") ||
		entries.some((entry) => entry.message.toLowerCase().includes("already exists"))
	) {
		return "alreadyExists";
	}
	if (entries.some((entry) => entry.type === "NOT_FOUND")) return "notFound";
	if (entries.some((entry) => entry.type === "FORBIDDEN" || entry.type === "UNAUTHORIZED")) return "unauthorized";
	if (entries.some((entry) => entry.type === "RATE_LIMITED")) return "rateLimited";
	if (status === undefined) return entries.length > 0 ? "rejected" : "transport";
	if (status === 404) return "notFound";
	if (status === 401) return "unauthorized";
	if (status === 429) return "rateLimited";
	if (status === 403) return tooOften ? "rateLimited" : "unauthorized";
	if (status >= 500) return "transport";
	return "rejected";
};

/**
 * A named GraphQL document, its variables, and how to read its answer.
 *
 * @remarks
 * This is the mechanism that makes `client.graphql` return a **domain value**
 * rather than an `unknown` the caller casts: one schema encodes the variables
 * the query declares, and another decodes its answer.
 *
 * This package owns the documents its resource services need; a consumer with a
 * domain of its own (GitHub Projects, say) builds its own `GraphQLDocument` and
 * gets the same typing and the same error taxonomy.
 *
 * @example
 * ```ts
 * import { GitHubClient, GraphQLDocument } from "@effected/github";
 * import { Effect, Schema } from "effect";
 *
 * const OwnerLogin = GraphQLDocument.make({
 *   name: "ownerLogin",
 *   document: `query ($owner: String!) { repositoryOwner(login: $owner) { login } }`,
 *   variables: Schema.Struct({ owner: Schema.String }),
 *   response: Schema.Struct({ repositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })) }),
 * });
 *
 * const login = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const data = yield* client.graphql(OwnerLogin, { owner: "effect-ts" });
 *   return data.repositoryOwner?.login;
 * });
 * ```
 *
 * @public
 */
export class GraphQLDocument<A, in out V extends Record<string, unknown>> {
	// `in out V`: a document takes exactly the variables it declares. Without the annotation one that declares fewer
	// would pass for one that declares more, and its schema would drop the rest in silence.
	private constructor(
		/** Names the span and the error's `operation`. */
		readonly name: string,
		/** The document text sent to GitHub. */
		readonly document: string,
		/** Decodes the raw `data` payload into the domain value. */
		readonly decode: (raw: unknown) => Effect.Effect<A, Schema.SchemaError>,
		/**
		 * Encodes the caller's variables into the object that is sent, or says
		 * why the document's schema refuses them.
		 */
		readonly encodeVariables: (variables: V) => Result.Result<Record<string, unknown>, Schema.SchemaError>,
		/**
		 * Extra request headers the document is sent with, keys lowercased.
		 *
		 * @remarks
		 * Empty unless {@link GraphQLDocument.make} was given `headers`. A
		 * document owns its headers because what they unlock, a preview media
		 * type in `accept` for instance, is a property of the fields it selects.
		 */
		readonly headers: Readonly<Record<string, string>>,
	) {}

	/**
	 * Build a document that declares no variables. Call it with `{}`.
	 *
	 * @remarks
	 * What it answers is inferred from `response`. Nothing but a `variables`
	 * schema can make a document take a variable: an annotation or a type
	 * argument that claims one does not compile.
	 */
	static make<A, I>(options: {
		readonly name: string;
		readonly document: string;
		readonly variables?: undefined;
		readonly response: Schema.Codec<A, I>;
		/** Extra request headers, under the rules of the overload that takes `variables`. */
		readonly headers?: Readonly<Record<string, string>> | undefined;
	}): GraphQLDocument<A, Record<string, never>>;
	/**
	 * Build a document from its text and the schemas of its two sides.
	 *
	 * @remarks
	 * Both types are inferred: what a call takes from `variables`, and what it
	 * answers from `response`.
	 */
	static make<A, I, V extends Record<string, unknown>>(options: {
		readonly name: string;
		readonly document: string;
		/**
		 * Encodes the variables of each call.
		 *
		 * @remarks
		 * Declare every variable the document does: a key the schema does not
		 * declare is not sent, and a value it refuses fails the call with kind
		 * `"refused"` before any request. A variable that holds keys of its own
		 * choosing, such as a mutation's open `input`, is a
		 * `Schema.Record(Schema.String, Schema.Unknown)`.
		 */
		readonly variables: Schema.Codec<V, Record<string, unknown>>;
		readonly response: Schema.Codec<A, I>;
		/**
		 * Extra request headers, sent with every call of this document.
		 *
		 * @remarks
		 * For what GitHub negotiates through a header, such as a preview media
		 * type in `accept`. Names are matched in any case and sent lowercased.
		 * `authorization`, `content-type`, `content-length` and `host` are
		 * refused with a `RangeError` when the document is built: the client
		 * owns the credential and the JSON body, and a document that could
		 * replace either would send the token, or the query, somewhere other
		 * than intended. The refusal is a wiring bug raised where it was
		 * written, as `repositoryPatch` raises one.
		 */
		readonly headers?: Readonly<Record<string, string>> | undefined;
	}): GraphQLDocument<A, V>;
	static make<A, I, V extends Record<string, unknown>>(options: {
		readonly name: string;
		readonly document: string;
		readonly variables?: Schema.Codec<V, Record<string, unknown>> | undefined;
		readonly response: Schema.Codec<A, I>;
		readonly headers?: Readonly<Record<string, string>> | undefined;
	}): GraphQLDocument<A, V> {
		const headers = documentHeaders(options.name, options.headers);
		const decode = Schema.decodeUnknownEffect(options.response);
		const encode = Schema.encodeUnknownResult(options.variables ?? NoVariables);
		return new GraphQLDocument<A, V>(
			options.name,
			options.document,
			(raw) => decode(raw),
			(variables) => encode(variables),
			headers,
		);
	}
}

/** The variables of a document that declares none. It refuses a key, where an empty struct would let any through. */
const NoVariables = Schema.Record(Schema.String, Schema.Never);

/**
 * Headers a GraphQL document may not set: the client owns the credential and
 * the JSON body.
 */
const RESERVED_GRAPHQL_HEADERS: ReadonlySet<string> = new Set([
	"authorization",
	"content-type",
	"content-length",
	"host",
]);

/** A document's headers, lowercased, or a `RangeError` naming a reserved one. */
const documentHeaders = (
	name: string,
	headers: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> => {
	const lowered: Record<string, string> = {};
	for (const [key, value] of Object.entries(headers ?? {})) {
		const header = key.toLowerCase();
		if (RESERVED_GRAPHQL_HEADERS.has(header)) {
			throw new RangeError(
				`GraphQLDocument "${name}" may not set the "${header}" header: the client owns the credential and the request body`,
			);
		}
		lowered[header] = value;
	}
	return lowered;
};

/**
 * A GraphQL connection's paging cursor, as GitHub answers it.
 *
 * @remarks
 * Select it in a document as `pageInfo { hasNextPage endCursor }` and decode
 * it with this schema.
 *
 * @public
 */
export const GraphQLPageInfo = Schema.Struct({
	hasNextPage: Schema.Boolean,
	endCursor: Schema.NullOr(Schema.String),
});

/**
 * One page of a GraphQL connection: its nodes and its cursor.
 *
 * @public
 */
export interface GraphQLConnection<N> {
	readonly nodes: ReadonlyArray<N>;
	readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
}

/**
 * The paging variables a connection document declares, as
 * `$first: Int!, $after: String`, and passes to the connection field.
 *
 * @public
 */
export interface GraphQLConnectionVariables {
	readonly first: number;
	readonly after: string | null;
}

/**
 * Walk a GraphQL connection page by page, as a stream of its nodes.
 *
 * @remarks
 * The cursor walk feeds the package's one pagination engine, the one every
 * REST list read runs through, so {@link PageOptions} means the same thing:
 * `perPage` is the connection's `first` (default 100, GitHub's ceiling) and
 * `maxPages` stops issuing requests rather than trimming afterwards.
 *
 * `document` declares `$first` and `$after`, in its text and in its
 * `variables` schema, and passes them to the connection. `connection` picks
 * that connection out of the decoded answer. `variables` is every other
 * variable of the document: the walk sends `first` as a number and `after` as
 * a string or `null`, so a document that takes less does not compile.
 *
 * The cursor advances only on a decoded page, so a retried call re-requests
 * the same page. A page claiming `hasNextPage` with no `endCursor`, or with
 * one the walk has already asked for, fails
 * `kind: "decode"` rather than ending early or looping.
 *
 * Every call goes through `client.graphql`, so it carries the document's
 * headers, the client's retry policy and its error taxonomy, and a test
 * double's `graphql` drives it.
 *
 * @example
 * ```ts
 * import { GitHubClient, GraphQLDocument, GraphQLPageInfo, paginateConnection } from "@effected/github";
 * import { Effect, Schema } from "effect";
 *
 * const Labels = GraphQLDocument.make({
 *   name: "repositoryLabels",
 *   document: `query ($owner: String!, $repo: String!, $first: Int!, $after: String) {
 *     repository(owner: $owner, name: $repo) {
 *       labels(first: $first, after: $after) { nodes { name } pageInfo { hasNextPage endCursor } }
 *     }
 *   }`,
 *   variables: Schema.Struct({
 *     owner: Schema.String,
 *     repo: Schema.String,
 *     first: Schema.Int,
 *     after: Schema.NullOr(Schema.String),
 *   }),
 *   response: Schema.Struct({
 *     repository: Schema.Struct({
 *       labels: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })), pageInfo: GraphQLPageInfo }),
 *     }),
 *   }),
 * });
 *
 * const names = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const labels = yield* paginateConnection(client, Labels, { owner: "effect-ts", repo: "effect" }, (data) => data.repository.labels);
 *   return labels.map((label) => label.name);
 * });
 * ```
 *
 * @public
 */
export const paginateConnectionStream = <A, V extends Record<string, unknown> & GraphQLConnectionVariables, N>(
	client: Pick<GitHubClientShape, "graphql">,
	document: GraphQLDocument<A, V> & {
		readonly encodeVariables: (variables: Omit<V, "first" | "after"> & GraphQLConnectionVariables) => unknown;
	},
	variables: Omit<V, "first" | "after">,
	connection: (data: A) => GraphQLConnection<N>,
	options?: PageOptions,
): Stream.Stream<N, GitHubGraphQLError> => {
	const first = options?.perPage ?? CONNECTION_PAGE_SIZE;
	const source = (): PageSource<N, GitHubGraphQLError> => {
		let after: string | null = null;
		let finished = false;
		const askedFor = new Set<string>();
		return {
			// The cast restores what `Omit` took apart: the `encodeVariables` bound on `document` is the proof that `V`
			// admits the rest plus the cursor.
			next: Effect.suspend(() => {
				if (finished) return Effect.succeed(Option.none());
				if (after !== null) askedFor.add(after);
				return Effect.flatMap(client.graphql(document, { ...variables, first, after } as unknown as V), (data) => {
					const page = connection(data);
					const { hasNextPage, endCursor } = page.pageInfo;
					if (hasNextPage && (endCursor === null || askedFor.has(endCursor))) {
						return Effect.fail(
							GitHubGraphQLError.decode(
								document.name,
								endCursor === null
									? "a page reported hasNextPage with no endCursor"
									: "a page answered a cursor that was already asked for, which would loop",
							),
						);
					}
					finished = !hasNextPage;
					after = endCursor;
					return Effect.succeed(Option.some(page.nodes));
				});
			}),
		};
	};
	return paginate(source, options?.maxPages);
};

/**
 * Collect every node of a GraphQL connection.
 *
 * @remarks
 * {@link paginateConnectionStream} run to completion; read it for the
 * variables, the paging and the failures.
 *
 * @public
 */
export const paginateConnection = <A, V extends Record<string, unknown> & GraphQLConnectionVariables, N>(
	client: Pick<GitHubClientShape, "graphql">,
	document: GraphQLDocument<A, V> & {
		readonly encodeVariables: (variables: Omit<V, "first" | "after"> & GraphQLConnectionVariables) => unknown;
	},
	variables: Omit<V, "first" | "after">,
	connection: (data: A) => GraphQLConnection<N>,
	options?: PageOptions,
): Effect.Effect<ReadonlyArray<N>, GitHubGraphQLError> =>
	Stream.runCollect(paginateConnectionStream(client, document, variables, connection, options));

/** GitHub's ceiling for a connection's `first`, and the default page size. */
const CONNECTION_PAGE_SIZE = 100;
