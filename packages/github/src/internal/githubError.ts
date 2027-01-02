import * as Schema from "effect/Schema";
import { retryAfterMillisFrom, saysTooOften } from "./headers.js";

/**
 * Why a GitHub call failed, as a value you can branch on.
 *
 * @remarks
 * Branch on this discriminant instead of string-matching an error message:
 * `alreadyExists` tells "someone else created it" apart from "that failed", so
 * an upsert needs no follow-up existence check.
 *
 * @public
 */
export const Kind = Schema.Literals([
	/** The resource is not there (404). Often not an error at all — see the `*Option` reads. */
	"notFound",
	/** The resource already exists (422/409 saying so). What makes `upsert` implementable. */
	"alreadyExists",
	/** GitHub understood the request and refused it: validation, policy, conflict. Only ever its own answer. */
	"rejected",
	/**
	 * A check in this package refused the call, not GitHub: a request it will not send, such as one to another
	 * host, or a reply it cannot use, such as a directory read as a file. Never carries a `status`.
	 */
	"refused",
	/** Credentials are missing, wrong, or lack the required scope. */
	"unauthorized",
	/** A rate limit — primary or secondary. Retryable, usually with a server-advised delay. */
	"rateLimited",
	/** The request never got a usable answer: 5xx, a network failure, an abort. Retryable. */
	"transport",
	/**
	 * An answer arrived that this package could not read or trust: one outside the schema or shape it expects, a
	 * page walk that would repeat a page, or an entry or a redirect with no usable address. Never carries a `status`.
	 */
	"decode",
]);

/**
 * The validation codes GitHub documents for a 422's `errors[].code`.
 *
 * @remarks
 * The complete documented set. Only `already_exists` earns its own
 * {@link GitHubError.Kind}; every other code classifies as `rejected`, and a
 * caller that needs to tell them apart reads {@link GitHubError.GitHubError}'s `validation`
 * or uses {@link GitHubError.hasValidationCode}.
 *
 * `missing` is the one that looks like `notFound` and is not: it names a
 * resource the request *referred to* — a commit sha, an assignee — not the one
 * it acted on. Routing it to `notFound` would let every
 * `catchIf(GitHubError.hasKind("notFound"), …)` recovery swallow a bad argument.
 *
 * @public
 */
export const ValidationCode = Schema.Literals([
	/** A resource the request referred to does not exist. */
	"missing",
	/** A required parameter was not sent. */
	"missing_field",
	/** A parameter is badly formatted. */
	"invalid",
	/** Another resource already has this value. Classifies as `alreadyExists`. */
	"already_exists",
	/** The parameters were invalid. */
	"unprocessable",
	/** No fixed meaning: read the entry's `message`. */
	"custom",
]);

/**
 * One entry from a failed response's `data.errors` array, as GitHub sent it.
 *
 * @remarks
 * Every field is optional because GitHub's entries vary by endpoint: the
 * releases endpoint sends `resource`, `code` and `field` with no `message`,
 * while a `custom` entry may carry only a `message`. `code` is a plain string
 * rather than {@link GitHubError.ValidationCode} so an unexpected code cannot make
 * the error itself fail to construct: a refused request must still surface as
 * a `GitHubError`, never as a defect.
 *
 * @public
 */
export class ValidationEntry extends Schema.Class<ValidationEntry>("GitHubValidationEntry")({
	/** The resource type GitHub validated, e.g. `"Release"`. */
	resource: Schema.optionalKey(Schema.String),
	/** The parameter at fault, e.g. `"tag_name"`. */
	field: Schema.optionalKey(Schema.String),
	/** GitHub's validation code — one of {@link GitHubError.ValidationCode} when documented. */
	code: Schema.optionalKey(Schema.String),
	/** GitHub's prose, when it sent any. */
	message: Schema.optionalKey(Schema.String),
}) {}

/**
 * Every REST failure this package produces, from every resource.
 *
 * @remarks
 * One error class, not one per resource: {@link GitHubError.Kind} routes and
 * `operation` identifies what was attempted. This mirrors `@effected/git`,
 * where classification happens once so no consumer string-matches stderr.
 *
 * @public
 */
export class GitHubError extends Schema.TaggedError<GitHubError>()("GitHubError", {
	/** Structural routing. Branch on this, never on the rendered message. */
	kind: Kind,
	/** What was attempted: a resource method (`"GitBranch.upsert"`) or a raw route. */
	operation: Schema.String,
	/** Human-readable cause, for logs and messages. Never a routing surface. */
	reason: Schema.String,
	/**
	 * GitHub's HTTP status, when the API answered the request with a failure. Absent otherwise: on a `refused` or
	 * `decode` error, on a `transport` error with no such answer (a network failure, an abort, a failed download
	 * from storage), and when a GitHub App client could not mint its token.
	 */
	status: Schema.optionalKey(Schema.Int),
	/**
	 * A server-advised delay before retrying, in milliseconds.
	 *
	 * @remarks
	 * Written by the client from `retry-after` or the rate-limit reset, and read
	 * by exactly one thing: the retry `Schedule`. It is a policy input, not
	 * information for a caller. Whether a failure is worth retrying at all is the
	 * derived `retryable` getter.
	 */
	retryAfterMillis: Schema.optionalKey(Schema.Int),
	/**
	 * GitHub's validation entries, when the failed response carried any.
	 *
	 * @remarks
	 * The structured half of a 422: branch on an entry's `code` and `field`
	 * rather than on `reason`. Absent when GitHub sent no `errors` array — some
	 * 422s ("Update is not a fast forward") are prose only.
	 */
	validation: Schema.optionalKey(Schema.Array(ValidationEntry)),
	/** The underlying failure, when one exists: a schema error, or the credential-free transport failure. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	/** `"GitBranch.upsert failed (422): Reference already exists"`. */
	override get message(): string {
		return this.status === undefined
			? `${this.operation} failed: ${this.reason}`
			: `${this.operation} failed (${this.status}): ${this.reason}`;
	}

	/**
	 * Whether retrying could plausibly succeed.
	 *
	 * @remarks
	 * Derived from `kind` rather than stored. A 404 or a
	 * validation rejection will fail identically on every attempt; only a
	 * transport failure or a rate limit can change its mind.
	 */
	get retryable(): boolean {
		return this.kind === "transport" || this.kind === "rateLimited";
	}
}

/**
 * The requested thing is not there.
 *
 * @public
 */
export const notFound = (operation: string, subject: string): GitHubError => {
	return new GitHubError({ kind: "notFound", operation, reason: `${subject} not found`, status: 404 });
};

/**
 * The thing you asked to create is already there.
 *
 * @public
 */
export const alreadyExists = (operation: string, subject: string): GitHubError => {
	return new GitHubError({
		kind: "alreadyExists",
		operation,
		reason: `${subject} already exists`,
		status: 422,
	});
};

/**
 * GitHub understood the request and refused it.
 *
 * @public
 */
export const rejected = (operation: string, status: number, reason: string): GitHubError => {
	return new GitHubError({ kind: "rejected", operation, reason, status });
};

/**
 * A check in this package refused the call. Carries no status, because GitHub refused nothing.
 *
 * @public
 */
export const refused = (operation: string, reason: string): GitHubError => {
	return new GitHubError({ kind: "refused", operation, reason });
};

/**
 * An answer arrived that could not be read or trusted. Carries no status.
 *
 * @public
 */
export const decodeFailed = (operation: string, reason: string, cause?: unknown): GitHubError => {
	return new GitHubError({
		kind: "decode",
		operation,
		reason,
		...(cause !== undefined ? { cause } : {}),
	});
};

/**
 * Classify a raw HTTP response: a status, its headers and its JSON body.
 *
 * @remarks
 * The single classification step for the whole package: the live client
 * classifies every failed response through here, every resource method's
 * failures with it, so the taxonomy cannot drift between resources. A test
 * records the same thing with `GitHubFixtures.makeRawFailure`, and a consumer that
 * fetched a response itself classifies it the same way.
 *
 * `reason` is `body.message`, else `HTTP <status>`, with an HTML page or an
 * overlong message replaced; `validation` comes from `body.errors`.
 *
 * Header names are matched in any case. `nowMillis` is passed in rather
 * than read from the wall clock so the function stays pure and total: it
 * turns an absolute rate-limit reset (an epoch second) into a delay, so it
 * must be the real current time, usually `Clock.currentTimeMillis` (the
 * `TestClock` under test). A zero would make the delay decades.
 *
 * @public
 */
export const fromResponse = (
	operation: string,
	response: {
		readonly status: number;
		readonly headers?: Readonly<Record<string, string>> | undefined;
		readonly body?: unknown;
	},
	nowMillis: number,
): GitHubError => {
	const body = asRecord(response.body);
	const message = typeof body?.message === "string" ? body.message : `HTTP ${response.status}`;
	return fromFacts(operation, factsFrom(response.status, lowercaseKeys(response.headers), message, body), nowMillis);
};

/**
 * Whether `u` is a {@link GitHubError}, by its tag as `Effect.catchTag` reads it, so an error built by another
 * resolved copy of this package is still one.
 */
const isGitHubError = (u: unknown): u is GitHubError => asRecord(u)?._tag === "GitHubError";

/**
 * A predicate over one or more kinds, for `Effect.catchIf`.
 *
 * @remarks
 * It takes any value and answers `false` for one that is not a
 * {@link GitHubError.GitHubError}, so it works on a channel that holds other errors
 * too. It never matches a `GraphQL.GitHubGraphQLError`: match that one by its own tag
 * and its `kind`.
 *
 * It narrows to a `GitHubError` of the kinds you list, so the handler sees
 * those kinds alone, and `GitHubError` stays in the error channel for the
 * others. A variable typed as a union of a few kinds narrows to those. Only a
 * kind typed as the whole `Kind` union, or a list of every kind, makes it a
 * plain predicate that narrows nothing.
 *
 * @example
 * ```ts
 * import { GitHubError } from "@effected/github";
 * import { Effect } from "effect";
 *
 * declare const read: Effect.Effect<string, GitHubError.GitHubError>;
 *
 * const orDefault = read.pipe(
 *   Effect.catchIf(GitHubError.hasKind("notFound"), () => Effect.succeed("")),
 * );
 * ```
 *
 * @public
 */
export const hasKind = <K extends (typeof Kind.literals)[number]>(
	...kinds: ReadonlyArray<K>
	// Narrowing to every kind would be `GitHubError` itself, which `catchIf` then drops from the error channel.
): [(typeof Kind.literals)[number]] extends [K]
	? (u: unknown) => boolean
	: (u: unknown) => u is GitHubError & { readonly kind: K } => {
	const set = new Set<string>(kinds);
	return (u: unknown): u is never => isGitHubError(u) && set.has(u.kind);
};

/**
 * Whether the failure means the credential itself is bad: no token, or one
 * that is invalid, expired or revoked.
 *
 * @remarks
 * `kind: "unauthorized"` covers two different answers on purpose, since a
 * caller usually recovers from both the same way. GitHub's **401** means
 * the request carried no usable credential; its **403** means the token is
 * fine but may not do this (a missing scope, a fine-grained token without
 * the permission, an App installation without access). This reads `status`
 * to tell them apart, and answers `true` for a 401 only. A 403 that is a
 * rate limit is `kind: "rateLimited"` and answers `false`.
 *
 * A client built with no token at all (`GitHubClient.layerFromToken` with
 * `token` unset) sends unauthenticated requests: a route that needs a
 * credential answers 401, which this reports, but a private repository
 * answers 404, `kind: "notFound"`, since GitHub does not confirm it exists.
 * To learn that no token is configured before any request, read the
 * layer's own failure: `GitHubClient.layerFromConfig` fails with core's
 * `ConfigError` (`_tag: "ConfigError"`) when `GITHUB_TOKEN`, or the name
 * it was given, is unset.
 *
 * It takes any value, and answers `false` for one that is not a
 * {@link GitHubError.GitHubError}.
 *
 * @example
 * ```ts
 * import { GitHubClient, GitHubError } from "@effected/github";
 * import { Effect } from "effect";
 *
 * declare const read: Effect.Effect<string, GitHubError.GitHubError, GitHubClient.GitHubClient>;
 *
 * const outcome = read.pipe(
 *   Effect.catchIf(GitHubError.isBadCredentials, () => Effect.succeed("the token is missing or invalid")),
 *   Effect.catchIf(GitHubError.hasKind("unauthorized"), () => Effect.succeed("the token may not do this")),
 *   Effect.provide(GitHubClient.layerFromConfig()),
 *   Effect.catchTag("ConfigError", () => Effect.succeed("no GITHUB_TOKEN is configured")),
 * );
 * ```
 *
 * @public
 */
export const isBadCredentials = (u: unknown): u is GitHubError & { readonly status: 401 } => {
	return isGitHubError(u) && u.status === 401;
};

/**
 * A predicate over GitHub's validation codes, for `Effect.catchIf`.
 *
 * @remarks
 * Matches when any entry in {@link GitHubError.GitHubError}'s `validation` carries one of
 * the codes. Use it for the distinctions {@link GitHubError.Kind} deliberately
 * does not draw, such as a `missing_field` against an `invalid`.
 *
 * It takes any value, and answers `false` for one that is not a
 * {@link GitHubError.GitHubError}. It never matches a `GraphQL.GitHubGraphQLError`: match
 * that one by its own tag and its `kind`.
 *
 * It narrows to an error whose `validation` is present, not to the codes you
 * ask for: read the entries to learn which one matched.
 *
 * @example
 * ```ts
 * import { GitHubError } from "@effected/github";
 * import { Effect } from "effect";
 *
 * declare const create: Effect.Effect<void, GitHubError.GitHubError>;
 *
 * const tolerant = create.pipe(
 *   Effect.catchIf(GitHubError.hasValidationCode("missing"), () => Effect.void),
 * );
 * ```
 *
 * @public
 */
export const hasValidationCode = (
	...codes: ReadonlyArray<(typeof ValidationCode.literals)[number]>
): ((u: unknown) => u is GitHubError & { readonly validation: ReadonlyArray<ValidationEntry> }) => {
	const set = new Set<unknown>(codes);
	// The tag proves nothing about the fields, so `validation` and its entries are read as unknown.
	return (u): u is GitHubError & { readonly validation: ReadonlyArray<ValidationEntry> } =>
		isGitHubError(u) && Array.isArray(u.validation) && u.validation.some((entry) => set.has(asRecord(entry)?.code));
};

/** What classification needs out of a failed response. */
interface Throwable {
	readonly status: number | undefined;
	readonly headers: Readonly<Record<string, unknown>> | undefined;
	readonly reason: string;
	readonly validation: ReadonlyArray<ValidationEntry>;
}

/**
 * The classification facts from a response's parts. `headers` must already be
 * lowercase-keyed.
 */
const factsFrom = (
	status: number | undefined,
	headers: Readonly<Record<string, unknown>> | undefined,
	message: string,
	data: Record<string, unknown> | undefined,
): Throwable => ({
	status,
	headers,
	reason: sanitizeReason(message),
	validation: readValidation(data),
});

/** Classify `facts` and build the error: the one place a `GitHubError` is classified. */
const fromFacts = (operation: string, facts: Throwable, nowMillis: number): GitHubError => {
	const retryAfterMillis = retryAfterMillisFrom(facts.headers, nowMillis);
	const kind = classify(facts, saysTooOften(facts.headers, retryAfterMillis));
	return new GitHubError({
		kind,
		operation,
		reason: facts.reason,
		...(facts.status !== undefined ? { status: facts.status } : {}),
		...(retryAfterMillis !== undefined ? { retryAfterMillis } : {}),
		...(facts.validation.length > 0 ? { validation: facts.validation } : {}),
	});
};

/** Header names as the transport delivers them: lowercase. A caller may write `Retry-After`. */
const lowercaseKeys = (
	headers: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> | undefined =>
	headers === undefined
		? undefined
		: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;

/**
 * GitHub answers some requests with an HTML error page whose body becomes a
 * multi-kilobyte "message".
 *
 * @remarks
 * An HTML body is never a useful reason string, and letting one through means
 * a log line with a whole web page in it.
 */
const sanitizeReason = (message: string): string => {
	const trimmed = message.trim();
	if (trimmed.startsWith("<") || trimmed.length > MAX_REASON_LENGTH) {
		return trimmed.startsWith("<")
			? "GitHub returned an HTML error page instead of a JSON response"
			: `${trimmed.slice(0, MAX_REASON_LENGTH)}…`;
	}
	return trimmed;
};

const MAX_REASON_LENGTH = 500;

/**
 * GitHub's validation failures arrive as `data.errors[]` entries.
 *
 * @remarks
 * Most entries are objects, but some endpoints answer with bare strings
 * (`"errors": ["Reference already exists"]`). A string entry is read as its
 * `message`, so the already-exists check still sees it.
 */
const readValidation = (data: Record<string, unknown> | undefined): ReadonlyArray<ValidationEntry> => {
	const errors = data?.errors;
	if (!Array.isArray(errors)) return [];
	const entries: Array<ValidationEntry> = [];
	for (const raw of errors) {
		const record = typeof raw === "string" ? { message: raw } : asRecord(raw);
		if (record === undefined) continue;
		const resource = stringField(record, "resource");
		const field = stringField(record, "field");
		const code = stringField(record, "code");
		const message = stringField(record, "message");
		if (resource === undefined && field === undefined && code === undefined && message === undefined) continue;
		entries.push(
			ValidationEntry.make({
				...(resource !== undefined ? { resource } : {}),
				...(field !== undefined ? { field } : {}),
				...(code !== undefined ? { code } : {}),
				...(message !== undefined ? { message } : {}),
			}),
		);
	}
	return entries;
};

const stringField = (record: Record<string, unknown>, key: string): string | undefined =>
	typeof record[key] === "string" ? record[key] : undefined;

const ALREADY_EXISTS = "already exists";

/** GitHub's documented validation-error code for a duplicate resource. */
const ALREADY_EXISTS_CODE = "already_exists";

const classify = (facts: Throwable, tooOften: boolean): (typeof Kind.literals)[number] => {
	const { status } = facts;
	if (status === undefined) return "transport";
	if (status === 404) return "notFound";
	if (status >= 500) return "transport";
	if (status === 429) return "rateLimited";
	if (status === 403) {
		// A 403 is GitHub's answer to BOTH "you may not" and "you have asked too
		// often". Only the headers tell them apart: an exhausted budget carries a
		// zeroed remaining count or an explicit delay.
		return tooOften ? "rateLimited" : "unauthorized";
	}
	if (status === 401) return "unauthorized";
	if (status === 422 || status === 409) {
		return saysAlreadyExists(facts) ? "alreadyExists" : "rejected";
	}
	return "rejected";
};

/**
 * @remarks
 * The structured code is the authority — the releases endpoint sends it with
 * no message at all. The prose checks cover endpoints that say so only in
 * words, such as `/git/refs` answering "Reference already exists".
 */
const saysAlreadyExists = (facts: Throwable): boolean => {
	if (facts.validation.some((entry) => entry.code === ALREADY_EXISTS_CODE)) return true;
	const reason = facts.reason.toLowerCase();
	if (reason.includes(ALREADY_EXISTS)) return true;
	return facts.validation.some((entry) => entry.message?.toLowerCase().includes(ALREADY_EXISTS) ?? false);
};
