// Whether a transport's error proves that the request never left this machine.
import { HttpClientError } from "effect/http";

/** The codes Node and undici give a connection that was never opened. */
const UNOPENED: ReadonlySet<unknown> = new Set([
	"ENOTFOUND",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"EHOSTUNREACH",
	"UND_ERR_CONNECT_TIMEOUT",
]);

/** How deep a chain of causes is followed. One that is deeper, or circular, proves nothing. */
const DEPTH = 8;

/**
 * Whether everything that failed under `cause` is a connection that was never opened. An error with neither a code nor
 * anything beneath it proves nothing, and so does one other code anywhere in the chain. A wrapper without a code, such
 * as `fetch`'s own `TypeError`, is judged by what is beneath it.
 */
const isUnopened = (cause: unknown, depth: number): boolean => {
	if (typeof cause !== "object" || cause === null || depth === 0) return false;
	const { code, errors, cause: inner } = cause as { code?: unknown; errors?: unknown; cause?: unknown };
	if (code !== undefined && !UNOPENED.has(code)) return false;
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
