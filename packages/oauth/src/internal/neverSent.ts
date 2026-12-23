// Whether a transport's error proves that the request never left this machine.
import { HttpClientError } from "effect/http";

/** The codes Node and undici give a connection that was never opened. */
const UNOPENED: ReadonlySet<unknown> = new Set([
	"ENOTFOUND",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"EHOSTUNREACH",
	"ETIMEDOUT",
	"UND_ERR_CONNECT_TIMEOUT",
]);

/** The codes an open socket gives too, when its network goes away or is silent: they prove something only from `connect`. */
const CONNECT_ONLY: ReadonlySet<unknown> = new Set(["ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT"]);

/** The calls that come before a connection: `connect`, `dns.lookup`'s `getaddrinfo`, and `dns.resolve`'s `queryA` and kin. */
const OPENING = /^(?:connect|getaddrinfo|query[A-Z][A-Za-z]*)$/;

/** How deep a chain of causes is followed. One that is deeper, or circular, proves nothing. */
const DEPTH = 8;

/**
 * Whether everything that failed under `cause` is a connection that was never opened. An error with neither a code nor
 * anything beneath it proves nothing, and so does one other code, or a call on an open socket (`read`, `write`),
 * anywhere in the chain. A wrapper without a code, such as `fetch`'s own `TypeError`, is judged by what is beneath it.
 */
const isUnopened = (cause: unknown, depth: number): boolean => {
	if (typeof cause !== "object" || cause === null || depth === 0) return false;
	const {
		code,
		syscall,
		errors,
		cause: inner,
	} = cause as { code?: unknown; syscall?: unknown; errors?: unknown; cause?: unknown };
	if (code !== undefined && !UNOPENED.has(code)) return false;
	if (syscall !== undefined && !(typeof syscall === "string" && OPENING.test(syscall))) return false;
	// An aggregate has its first member's code and no call of its own: the member is asked.
	if (CONNECT_ONLY.has(code) && syscall !== "connect" && !Array.isArray(errors)) return false;
	const beneath = [...(Array.isArray(errors) ? errors : []), ...(inner === undefined ? [] : [inner])];
	// An aggregate takes its code from its first member, so its members decide, and one with none proves nothing.
	if (beneath.length === 0) return code !== undefined && !Array.isArray(errors);
	return beneath.every((next) => isUnopened(next, depth - 1));
};

/** Whether `error`, from an `HttpClient`, is certain to mean that the request was not sent. */
export const neverSent = (error: unknown): boolean => {
	if (!HttpClientError.isHttpClientError(error) || error.reason._tag !== "TransportError") return false;
	try {
		return isUnopened(error.reason.cause, DEPTH);
	} catch {
		// A property that throws when it is read proves nothing.
		return false;
	}
};
