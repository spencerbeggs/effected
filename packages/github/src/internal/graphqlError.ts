import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as Schema from "effect/Schema";
import { retryAfterMillisFrom, saysTooOften } from "./headers.js";
import { scrubThrowable } from "./scrub.js";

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
