/**
 * Typed GraphQL documents, the cursor walk over a connection, and the error a GraphQL call fails with.
 *
 * @packageDocumentation
 */

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type * as GitHubClient from "./GitHubClient.js";
import type { GitHubGraphQLError } from "./internal/graphqlError.js";
import { errorDecodeFailed } from "./internal/graphqlError.js";
import type { PageSource } from "./internal/paginate.js";
import { paginate } from "./internal/paginate.js";
import type { PageOptions } from "./PageOptions.js";

export {
	ErrorEntry,
	GitHubGraphQLError,
	errorDecodeFailed,
	errorFromThrowable,
	errorRefused,
} from "./internal/graphqlError.js";

/** `new Document(...)`, for `makeDocument`: the constructor is closed, so the class hands it out. */
let newDocument: <A, V extends Record<string, unknown>>(
	name: string,
	document: string,
	decode: (raw: unknown) => Effect.Effect<A, Schema.SchemaError>,
	encodeVariables: (variables: V) => Result.Result<Record<string, unknown>, Schema.SchemaError>,
	headers: Readonly<Record<string, string>>,
) => Document<A, V>;

/**
 * A named GraphQL document, its variables, and how to read its answer.
 *
 * @remarks
 * This is the mechanism that makes `client.graphql` return a **domain value**
 * rather than an `unknown` the caller casts: one schema encodes the variables
 * the query declares, and another decodes its answer.
 *
 * This package owns the documents its resource services need; a consumer with a
 * domain of its own (GitHub Projects, say) builds its own `Document` and
 * gets the same typing and the same error taxonomy.
 *
 * @example
 * ```ts
 * import { GitHubClient, GraphQL } from "@effected/github";
 * import { Effect, Schema } from "effect";
 *
 * const OwnerLogin = GraphQL.makeDocument({
 *   name: "ownerLogin",
 *   document: `query ($owner: String!) { repositoryOwner(login: $owner) { login } }`,
 *   variables: Schema.Struct({ owner: Schema.String }),
 *   response: Schema.Struct({ repositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })) }),
 * });
 *
 * const login = Effect.gen(function* () {
 *   const client = yield* GitHubClient.GitHubClient;
 *   const data = yield* client.graphql(OwnerLogin, { owner: "effect-ts" });
 *   return data.repositoryOwner?.login;
 * });
 * ```
 *
 * @public
 */
export class Document<A, in out V extends Record<string, unknown>> {
	static {
		newDocument = (name, document, decode, encodeVariables, headers) =>
			new Document(name, document, decode, encodeVariables, headers);
	}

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
		 * Empty unless {@link GraphQL.makeDocument} was given `headers`. A
		 * document owns its headers because what they unlock, a preview media
		 * type in `accept` for instance, is a property of the fields it selects.
		 */
		readonly headers: Readonly<Record<string, string>>,
	) {}
}

/**
 * Build a document that declares no variables. Call it with `{}`.
 *
 * @remarks
 * What it answers is inferred from `response`. Nothing but a `variables`
 * schema can make a document take a variable: an annotation or a type
 * argument that claims one does not compile.
 *
 * @public
 */
export function makeDocument<A, I>(options: {
	readonly name: string;
	readonly document: string;
	readonly variables?: undefined;
	readonly response: Schema.Codec<A, I>;
	/** Extra request headers, under the rules of the overload that takes `variables`. */
	readonly headers?: Readonly<Record<string, string>> | undefined;
}): Document<A, Record<string, never>>;
/**
 * Build a document from its text and the schemas of its two sides.
 *
 * @remarks
 * Both types are inferred: what a call takes from `variables`, and what it
 * answers from `response`.
 *
 * @public
 */
export function makeDocument<A, I, V extends Record<string, unknown>>(options: {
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
	 * written, as `RepositoryPatch.makeUnsafe` raises one.
	 */
	readonly headers?: Readonly<Record<string, string>> | undefined;
}): Document<A, V>;
export function makeDocument<A, I, V extends Record<string, unknown>>(options: {
	readonly name: string;
	readonly document: string;
	readonly variables?: Schema.Codec<V, Record<string, unknown>> | undefined;
	readonly response: Schema.Codec<A, I>;
	readonly headers?: Readonly<Record<string, string>> | undefined;
}): Document<A, V> {
	const headers = documentHeaders(options.name, options.headers);
	const decode = Schema.decodeUnknownEffect(options.response);
	const encode = Schema.encodeUnknownResult(options.variables ?? NoVariables);
	return newDocument(
		options.name,
		options.document,
		(raw) => decode(raw),
		(variables) => encode(variables),
		headers,
	);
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
export const PageInfo = Schema.Struct({
	hasNextPage: Schema.Boolean,
	endCursor: Schema.NullOr(Schema.String),
});

/**
 * One page of a GraphQL connection: its nodes and its cursor.
 *
 * @public
 */
export interface Connection<N> {
	readonly nodes: ReadonlyArray<N>;
	readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
}

/**
 * The paging variables a connection document declares, as
 * `$first: Int!, $after: String`, and passes to the connection field.
 *
 * @public
 */
export interface ConnectionVariables {
	readonly first: number;
	readonly after: string | null;
}

/**
 * Walk a GraphQL connection page by page, as a stream of its nodes.
 *
 * @remarks
 * The cursor walk feeds the package's one pagination engine, the one every
 * REST list read runs through, so {@link PageOptions.PageOptions} means the same thing:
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
 * GitHub answers `null` for a node the token cannot see. Declare `nodes` as an
 * array of `Schema.NullOr(...)`, or a page with one fails `kind: "decode"`. The walk drops
 * every `null`, so what it emits needs no filter, and a page of nothing but
 * `null` still counts as a page and moves the cursor on. An answer that also
 * carries `errors` still fails the call, whatever its nodes hold.
 *
 * Every call goes through `client.graphql`, so it carries the document's
 * headers, the client's retry policy and its error taxonomy, and a test
 * double's `graphql` drives it.
 *
 * @example
 * ```ts
 * import { GitHubClient, GraphQL } from "@effected/github";
 * import { Effect, Schema } from "effect";
 *
 * const Labels = GraphQL.makeDocument({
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
 *       labels: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })), pageInfo: GraphQL.PageInfo }),
 *     }),
 *   }),
 * });
 *
 * const names = Effect.gen(function* () {
 *   const client = yield* GitHubClient.GitHubClient;
 *   const labels = yield* GraphQL.paginateConnection(client, Labels, { owner: "effect-ts", repo: "effect" }, (data) => data.repository.labels);
 *   return labels.map((label) => label.name);
 * });
 * ```
 *
 * @public
 */
export const paginateConnectionStream = <A, V extends Record<string, unknown> & ConnectionVariables, N>(
	client: Pick<GitHubClient.Shape, "graphql">,
	document: Document<A, V> & {
		readonly encodeVariables: (variables: Omit<V, "first" | "after"> & ConnectionVariables) => unknown;
	},
	variables: Omit<V, "first" | "after">,
	connection: (data: A) => Connection<N>,
	options?: PageOptions,
): Stream.Stream<NonNullable<N>, GitHubGraphQLError> => {
	const first = options?.perPage ?? CONNECTION_PAGE_SIZE;
	const source = (): PageSource<NonNullable<N>, GitHubGraphQLError> => {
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
							errorDecodeFailed(
								document.name,
								endCursor === null
									? "a page reported hasNextPage with no endCursor"
									: "a page answered a cursor that was already asked for, which would loop",
							),
						);
					}
					finished = !hasNextPage;
					after = endCursor;
					return Effect.succeed(Option.some(page.nodes.filter(isPresent)));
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
 * {@link GraphQL.paginateConnectionStream} run to completion; read it for the
 * variables, the paging, the `null` nodes it drops and the failures.
 *
 * @public
 */
export const paginateConnection = <A, V extends Record<string, unknown> & ConnectionVariables, N>(
	client: Pick<GitHubClient.Shape, "graphql">,
	document: Document<A, V> & {
		readonly encodeVariables: (variables: Omit<V, "first" | "after"> & ConnectionVariables) => unknown;
	},
	variables: Omit<V, "first" | "after">,
	connection: (data: A) => Connection<N>,
	options?: PageOptions,
): Effect.Effect<ReadonlyArray<NonNullable<N>>, GitHubGraphQLError> =>
	Stream.runCollect(paginateConnectionStream(client, document, variables, connection, options));

/** Whether GitHub answered the node itself, and not `null` for one the token cannot see. */
const isPresent = <N>(node: N): node is NonNullable<N> => node !== null && node !== undefined;

/** GitHub's ceiling for a connection's `first`, and the default page size. */
const CONNECTION_PAGE_SIZE = 100;
