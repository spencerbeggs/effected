import { Headers, HttpBody, HttpClientError, HttpClientRequest, HttpClientResponse, UrlParams } from "effect/http";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";

/**
 * The value written in place of a sensitive header or query parameter.
 */
const REDACTED = "REDACTED";

const SENSITIVE_HEADERS: ReadonlyArray<string | RegExp> = [
	"authorization",
	"proxy-authorization",
	"cookie",
	"set-cookie",
	"x-api-key",
	"private-token",
	// `x-auth-token`, `x-github-token`, `x-amz-security-token`,
	// `x-goog-api-key`, `x-hub-signature-256`, `x-npm-otp`-style headers.
	/^x-(?:.+-)?(?:token|api-?key|secret|signature(?:-\d+)?|auth(?:orization)?|credentials?|otp|password)$/i,
];

const SENSITIVE_QUERY_NAMES: ReadonlyArray<string | RegExp> = [
	// Core's own `UrlParams.CurrentRedactedNames` defaults (which include the
	// SigV4 presigned-URL set and Azure SAS `sig`).
	"X-Amz-Signature",
	"X-Amz-Credential",
	"X-Amz-Security-Token",
	"AWSAccessKeyId",
	"Signature",
	"sig",
	"X-Goog-Signature",
	// Bearer-shaped tokens and secrets carried in a query string.
	"token",
	/^(?:access|refresh|id|session|auth)[_-]?token$/i,
	/^api[_-]?key$/i,
	/^client[_-]?secret$/i,
	"secret",
	"password",
	"code",
];

const isSensitiveHeader = (name: string): boolean => Headers.isRedactedName(name, SENSITIVE_HEADERS);

const url = (raw: string): string => {
	const hash = raw.indexOf("#");
	const head = UrlParams.redactUrl(hash === -1 ? raw : raw.slice(0, hash), SENSITIVE_QUERY_NAMES);
	if (hash === -1) return head;
	// Core leaves the fragment alone; an implicit-grant redirect carries
	// `#access_token=…` there, so it is redacted as a query string.
	return `${head}#${UrlParams.redactUrl(`?${raw.slice(hash + 1)}`, SENSITIVE_QUERY_NAMES).slice(1)}`;
};

const isLetter = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
const isSchemeChar = (code: number): boolean =>
	isLetter(code) || (code >= 48 && code <= 57) || code === 43 || code === 45 || code === 46;
const URL_STOP = /[\s"'<>`]/;

// Every `scheme://…` in `raw` redacted by `url`: exactly the matches of
// /[a-z][a-z\d+.-]*:\/\/[^\s"'<>`]+/gi, found by a hand scan.
//
// Written as a scan, not that regex, because the regex is quadratic: on a long
// scheme-shaped run with no `://` every start position rescans the run. The
// scan finds each `://` once, walks back over its scheme run to the run's
// first letter (where the regex's leftmost match starts), and forward over the
// tail. A lookbehind anchor, (?<![a-z\d+.-]), is not equivalent: it misses a
// URL whose run starts with a digit, `+`, `.` or `-`.
const urlsInText = (raw: string): string => {
	let out = "";
	let copied = 0;
	let from = 0;
	for (;;) {
		const separator = raw.indexOf("://", from);
		if (separator === -1) break;
		let start = separator;
		while (start > copied && isSchemeChar(raw.charCodeAt(start - 1))) start--;
		while (start < separator && !isLetter(raw.charCodeAt(start))) start++;
		// Refuse before scanning the tail: a refused `://` must cost O(1) past
		// its scheme run, or `1://1://…` rescans the rest of the input per `://`.
		if (start === separator || separator + 3 >= raw.length || URL_STOP.test(raw.charAt(separator + 3))) {
			from = separator + 1;
			continue;
		}
		let end = separator + 4;
		while (end < raw.length && !URL_STOP.test(raw.charAt(end))) end++;
		out += raw.slice(copied, start) + url(raw.slice(start, end));
		copied = end;
		from = end;
	}
	return copied === 0 ? raw : out + raw.slice(copied);
};

// A scheme word, case-insensitive as RFC 9110 auth schemes are, and the run
// after it. `\s+` and the run's class are disjoint, so the scan is linear.
const CREDENTIAL_IN_TEXT = /\b(bearer|basic|token)\s+([A-Za-z0-9._~+/=-]{8,})/gi;
const CREDENTIAL_MARK = /[\d_+/=]/;
const INNER_UPPER = /[A-Z]/;

/**
 * Whether a run after a scheme word reads as a credential rather than the
 * next word of a sentence: it carries a digit, `_`, `+`, `/` or `=`, or an
 * uppercase letter after its first character. Prose (`invalid token provided
 * by`) carries none.
 */
const isCredentialShaped = (value: string): boolean => CREDENTIAL_MARK.test(value) || INNER_UPPER.test(value.slice(1));

const text = (raw: string): string =>
	urlsInText(raw).replace(CREDENTIAL_IN_TEXT, (match, scheme: string, value: string) =>
		isCredentialShaped(value) ? `${scheme} ${REDACTED}` : match,
	);

const headers = (input: Headers.Headers, options?: { readonly dropCookies?: boolean }): Headers.Headers => {
	const out: Record<string, string> = {};
	for (const [name, value] of Object.entries(input)) {
		if (options?.dropCookies === true && (name === "set-cookie" || name === "cookie")) continue;
		out[name] = isSensitiveHeader(name) ? REDACTED : value;
	}
	return Headers.fromInput(out);
};

const request = (input: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
	HttpClientRequest.makeWith(
		input.method,
		url(input.url),
		UrlParams.make(
			input.urlParams.params.map(([name, value]): readonly [string, string] => [
				name,
				typeof value !== "string" || UrlParams.isRedactedName(name, SENSITIVE_QUERY_NAMES) ? REDACTED : value,
			]),
		),
		// A fragment can carry an implicit-grant `access_token`; it never reaches
		// the server, so nothing a human debugs is lost by dropping it.
		Option.none(),
		headers(input.headers),
		HttpBody.empty,
	);

const response = (
	input: HttpClientResponse.HttpClientResponse,
	scrubbedRequest: HttpClientRequest.HttpClientRequest = request(input.request),
): HttpClientResponse.HttpClientResponse => {
	const source = new Response(null, { headers: headers(input.headers, { dropCookies: true }) });
	// `Response` refuses a status outside 200–599 at construction; the stand-in
	// reports the original status and the redacted final URL regardless.
	Object.defineProperty(source, "status", { value: input.status });
	Object.defineProperty(source, "url", { value: input.url === "" ? "" : url(input.url) });
	return HttpClientResponse.fromWeb(scrubbedRequest, source);
};

const isResponse = (u: unknown): u is HttpClientResponse.HttpClientResponse =>
	Predicate.hasProperty(u, HttpClientResponse.TypeId);

const REASON_TAGS: ReadonlySet<unknown> = new Set([
	"TransportError",
	"EncodeError",
	"InvalidUrlError",
	"StatusCodeError",
	"DecodeError",
	"EmptyBodyError",
]);

// A bare reason (`error.reason`) kept on its own still holds the live request.
const isReason = (u: unknown): u is HttpClientError.HttpClientErrorReason =>
	Predicate.hasProperty(u, "_tag") &&
	REASON_TAGS.has(read(u, "_tag")) &&
	HttpClientRequest.isHttpClientRequest(read(u, "request"));

const MAX_CAUSE_DEPTH = 8;

const UNREADABLE = "a value that could not be read";

// A kept cause is whatever was thrown, and reading it can throw: a hostile
// getter, a revoked proxy, or a platform accessor that checks its receiver
// (`DOMException.prototype.name`). A scrub that throws turns a typed failure
// into a defect, so every read of a foreign value goes through here.
const attempt = <A, B>(read: () => A, fallback: B): A | B => {
	try {
		return read();
	} catch {
		return fallback;
	}
};

const read = (value: object, key: string): unknown =>
	attempt(() => (value as Readonly<Record<string, unknown>>)[key], undefined);

const readString = (value: object, key: string): string | undefined => {
	const field = read(value, key);
	return typeof field === "string" ? field : undefined;
};

// Defined, never assigned: an assignment throws where the prototype has a
// getter and no setter, as `DOMException.prototype` does for `name`.
const define = (target: object, key: string, value: unknown, enumerable: boolean): void => {
	Object.defineProperty(target, key, { value, enumerable, writable: true, configurable: true });
};

// By name, so a `SyntaxError` thrown in another realm is one too.
const isSyntaxError = (u: unknown): u is object =>
	attempt(() => u instanceof SyntaxError, false) ||
	(typeof u === "object" && u !== null && read(u, "name") === "SyntaxError");

// V8's one wording for text that stops early; it quotes nothing.
const JSON_ENDED_EARLY = "Unexpected end of JSON input";
const JSON_POSITION = / at position \d+(?: \(line \d+ column \d+\))?$/;

// The message of a `JSON.parse` failure quotes the text it refused, and for a
// response that text is the body: V8 quotes about ten characters, or all of a
// short text, and JavaScriptCore a whole word. So no wording is kept but the
// position, which is only digits, and the fixed one above.
const syntaxError = (input: object): SyntaxError => {
	const quoted = readString(input, "message") ?? "";
	const copy = new SyntaxError(
		quoted === JSON_ENDED_EARLY
			? quoted
			: `${/json/i.test(quoted) ? "invalid JSON" : "invalid syntax"}${JSON_POSITION.exec(quoted)?.[0] ?? ""}`,
	);
	// The stack repeats the message, over several lines when the quoted text has
	// them. It is cut off only where it is exactly the header, and a stack that
	// starts otherwise is dropped, since its text cannot be told from its frames.
	const header = `SyntaxError: ${quoted}`;
	const stack = readString(input, "stack");
	const frames = stack?.startsWith(header) ? text(stack.slice(header.length)) : "";
	define(copy, "stack", `SyntaxError: ${copy.message}${frames}`, false);
	return copy;
};

// How to copy a value this module knows the shape of, or `undefined` for one it does not.
const copierOf = (value: unknown, depth: number): (() => unknown) | undefined => {
	if (HttpClientError.isHttpClientError(value)) return () => error(value, depth);
	if (HttpClientRequest.isHttpClientRequest(value)) return () => request(value);
	if (isResponse(value)) return () => response(value);
	if (isSyntaxError(value)) return () => syntaxError(value);
	if (isReason(value)) return () => reason(value, depth);
	return undefined;
};

// The redacted copy of a value `copierOf` knows, or `undefined`. One that
// cannot be copied is replaced, never handed back: it may hold a credential.
// So is one `copierOf` cannot ask about. Its field reads are guarded, so only
// a proxy gets there: a revoked one, or one that throws on `in` and may still
// answer a read of the request it hides.
const known = (value: unknown, depth: number): unknown => {
	const copy = attempt(
		() => copierOf(value, depth),
		() => undefined,
	);
	return copy === undefined ? undefined : (attempt(copy, undefined) ?? new Error(UNREADABLE));
};

const foreign = (value: unknown, depth: number): unknown => {
	if (typeof value === "string") return text(value);
	if (value === null || typeof value !== "object") return value;
	if (depth >= MAX_CAUSE_DEPTH) return undefined;
	return known(value, depth + 1) ?? attempt(() => rebuilt(value, depth), undefined) ?? new Error(UNREADABLE);
};

// An empty error for `value`'s fields to be written on. It has the same
// prototype, so `instanceof TypeError` still answers as it did.
const shell = (value: Error, message: string): Error => {
	const prototype = Object.getPrototypeOf(value);
	// A `DOMException` (the `AbortError` an aborted fetch rejects with) is built
	// by its constructor: its accessors throw on an object that was not.
	if (attempt(() => value instanceof DOMException, false)) {
		return Object.setPrototypeOf(new DOMException(message, text(readString(value, "name") ?? "Error")), prototype);
	}
	const copy: Error = Object.create(prototype);
	define(copy, "message", message, false);
	return copy;
};

const rebuilt = (value: object, depth: number): Error => {
	const isError = value instanceof Error;
	const copy = isError ? shell(value, text(readString(value, "message") ?? "")) : new Error(text(safeString(value)));
	if (isError) {
		const name = readString(value, "name");
		if (name !== undefined && name !== read(copy, "name")) define(copy, "name", text(name), true);
		const stack = readString(value, "stack");
		if (stack !== undefined) define(copy, "stack", text(stack), false);
	}
	// Keep the primitive facts a human debugs a transport failure with
	// (`code`, `errno`, `syscall`, `address`, `port`); drop every object.
	for (const key of Object.keys(value)) {
		if (key === "message" || key === "stack" || key === "cause") continue;
		const field = read(value, key);
		if (typeof field === "string") define(copy, key, text(field), true);
		else if (Predicate.isNumber(field) || Predicate.isBoolean(field)) define(copy, key, field, true);
	}
	const cause = read(value, "cause");
	const nested = cause === undefined ? undefined : foreign(cause, depth + 1);
	if (nested !== undefined) define(copy, "cause", nested, true);
	return copy;
};

const safeString = (value: object): string =>
	attempt(
		() => String(value),
		attempt(() => Object.prototype.toString.call(value), UNREADABLE),
	);

const optional = <K extends string, V>(key: K, value: V | undefined): { readonly [P in K]?: V } =>
	(value === undefined ? {} : { [key]: value }) as { readonly [P in K]?: V };

const reason = (input: HttpClientError.HttpClientErrorReason, depth: number): HttpClientError.HttpClientErrorReason => {
	const scrubbedRequest = request(input.request);
	const cause = foreign(input.cause, depth);
	const base = {
		request: scrubbedRequest,
		...optional("cause", cause),
		...optional("description", input.description === undefined ? undefined : text(input.description)),
	};
	switch (input._tag) {
		case "TransportError":
			return new HttpClientError.TransportError(base);
		case "EncodeError":
			return new HttpClientError.EncodeError(base);
		case "InvalidUrlError":
			return new HttpClientError.InvalidUrlError(base);
		case "StatusCodeError":
			return new HttpClientError.StatusCodeError({ ...base, response: response(input.response, scrubbedRequest) });
		case "DecodeError":
			return new HttpClientError.DecodeError({ ...base, response: response(input.response, scrubbedRequest) });
		case "EmptyBodyError":
			return new HttpClientError.EmptyBodyError({ ...base, response: response(input.response, scrubbedRequest) });
	}
};

const error = (input: HttpClientError.HttpClientError, depth = 0): HttpClientError.HttpClientError =>
	attempt(() => new HttpClientError.HttpClientError({ reason: reason(input.reason, depth) }), undefined) ??
	// Only a malformed or hostile error gets here. It keeps nothing of the
	// input, and stays the type the caller's error channel says.
	new HttpClientError.HttpClientError({
		reason: new HttpClientError.TransportError({ request: HttpClientRequest.empty, description: UNREADABLE }),
	});

/**
 * Credential-free copies of core HTTP client values, for keeping as an error's
 * `cause` or field.
 *
 * @remarks
 * Core's `HttpClientError` keeps the live request — and so its
 * `authorization`, `cookie` and `proxy-authorization` headers — as a plain
 * readable field. Core redacts them only when *rendering* (`toJSON`,
 * inspect); a logger, serializer or consumer that walks the object reads the
 * token. A kit error that keeps an `HttpClientError` (or its request) as
 * `cause` therefore leaks it. Sanitize at the point the cause is kept:
 * `cause: HttpRedaction.cause(cause)`.
 *
 * Every copy keeps what a human debugs with — the method, the URL (userinfo
 * and sensitive query values replaced by `REDACTED`), the status, and the
 * response headers minus `set-cookie` and `cookie` — and drops request and
 * response bodies and a request's separate `hash`. A fragment written into the
 * URL string is kept, with its query-shaped sensitive values (an implicit-grant
 * `access_token`, say) replaced by `REDACTED`. Sensitive header values (`authorization`,
 * `proxy-authorization`, `cookie`, `set-cookie`, `x-api-key`,
 * `private-token` and the `x-*-token` / `x-*-api-key` / `x-*-signature`
 * family) read `REDACTED`. Sensitive query parameters are core's own
 * redaction list (the SigV4 presigned set, `Signature`, Azure SAS `sig`)
 * plus `token`, `*_token`, `api_key`, `client_secret`, `secret`, `password`
 * and `code`.
 *
 * A foreign cause nested inside an HTTP error (the `TypeError` a fetch
 * rejects with) is rebuilt on the same prototype — `instanceof` still
 * answers — with its message and stack passed through
 * {@link HttpRedaction.text} and its primitive fields (`code`, `errno`,
 * `syscall`, `port`) kept; object-valued fields are dropped, since nothing
 * can vouch for what they hold. A `DOMException` stays one, so the
 * `AbortError` of an aborted request keeps its name and code.
 *
 * A `SyntaxError`, which core's `json` keeps when a body is not JSON, quotes
 * the start of that body in its message and its stack: ten characters of a
 * token, or all of a short one. Its copy is a `SyntaxError` that quotes
 * nothing and keeps the stack's frames. It says `invalid JSON`, with the
 * position when the engine gave one, `Unexpected end of JSON input` unchanged
 * for text that stops early, or `invalid syntax` when the original message
 * does not mention JSON.
 *
 * Pure and dependency-free beyond core `effect/http`: no `node:` import, so
 * it runs on Cloudflare Workers.
 *
 * @example
 * ```ts
 * import { HttpRedaction } from "@effected/crypto";
 *
 * console.log(HttpRedaction.url("https://user:pw@registry.test/pkg?token=abc&page=2"));
 * // => "https://REDACTED:REDACTED@registry.test/pkg?token=REDACTED&page=2"
 * ```
 *
 * @public
 */
export class HttpRedaction {
	private constructor() {}

	/**
	 * Whether a header name carries a credential (case-insensitive).
	 */
	static readonly isSensitiveHeader: (name: string) => boolean = isSensitiveHeader;

	/**
	 * A URL with its userinfo and sensitive query (and query-shaped fragment)
	 * values replaced by `REDACTED`; every other character is preserved.
	 */
	static readonly url: (url: string) => string = url;

	/**
	 * Free text with every embedded URL redacted as {@link HttpRedaction.url}
	 * does and every `Bearer`, `Basic` or `token` credential replaced.
	 *
	 * @remarks
	 * The scheme word matches in any case (`bearer`, `Token`). The run after it
	 * — at least 8 characters of `A-Z a-z 0-9 . _ ~ + / = -` — is replaced only
	 * when it reads as a credential: it carries a digit, `_`, `+`, `/` or `=`,
	 * or an uppercase letter after its first character. That covers npm
	 * (`npm_…`), GitHub (`ghp_…`, `ghs_…`, `github_pat_…`), JWTs and Basic
	 * credentials, and leaves prose alone: "invalid token provided by" is
	 * unchanged. An all-lowercase, letters-only credential is not recognised.
	 *
	 * Linear in the length of the text: a server's error body is attacker-sized
	 * input, so no step rescans it.
	 */
	static readonly text: (text: string) => string = text;

	/**
	 * A copy of a request with sensitive header and query values redacted,
	 * the URL redacted (see {@link HttpRedaction.url}), and the body and the
	 * separate `hash` dropped.
	 */
	static readonly request: (request: HttpClientRequest.HttpClientRequest) => HttpClientRequest.HttpClientRequest = (
		input,
	) => request(input);

	/**
	 * A body-less copy of a response: its status, its redacted final URL, its
	 * headers minus `set-cookie` and `cookie` with sensitive values redacted,
	 * and a redacted copy of its request.
	 */
	static readonly response: (response: HttpClientResponse.HttpClientResponse) => HttpClientResponse.HttpClientResponse =
		(input) => response(input);

	/**
	 * A copy of an `HttpClientError` whose request, response and nested cause
	 * are all redacted copies. Its `_tag`, reason `_tag`, status and message
	 * shape are unchanged.
	 *
	 * @remarks
	 * It never throws. An error whose request or reason cannot be read is
	 * replaced by a `TransportError` that says so and keeps nothing of it.
	 */
	static readonly error: (error: HttpClientError.HttpClientError) => HttpClientError.HttpClientError = (input) =>
		error(input);

	/**
	 * Sanitize a value about to be kept as a `cause`: an `HttpClientError`,
	 * one of its reasons, a request or a response becomes its redacted copy,
	 * and a `SyntaxError`, which `JSON.parse` throws with a piece of its input
	 * in the message, becomes one that quotes nothing.
	 * Anything else — a `SchemaError`, a kit error, a plain `Error`, a string
	 * — is returned unchanged, by identity, so the call is safe at a site
	 * whose cause is only sometimes an HTTP value.
	 *
	 * @remarks
	 * It never throws. An HTTP value that cannot be read (a getter that throws,
	 * say) is replaced by an `Error` that says so and keeps nothing of it, and
	 * so is a proxy that will not say whether it is one.
	 */
	static readonly cause = (cause: unknown): unknown => known(cause, 0) ?? cause;
}
