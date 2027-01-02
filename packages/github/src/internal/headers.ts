// Reading GitHub's response headers.
//
// Headers arrive as a plain object whose values may be `string`, `number` or
// absent (a caller's own record for `GitHubError.fromResponse`, or the
// transport's), so every read here is defensive about both. The transport
// lowercases header names; `fromResponse` lowercases a caller's.

import * as Duration from "effect/Duration";
import * as Headers from "effect/http/Headers";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

/** A header's value as a string, when it is present and non-empty. */
export const headerString = (
	headers: Readonly<Record<string, unknown>> | undefined,
	name: string,
): string | undefined => {
	const value = headers?.[name];
	if (typeof value === "string") return value.length > 0 ? value : undefined;
	if (typeof value === "number") return String(value);
	return undefined;
};

/** A header's value as a finite integer, when it parses as one. */
export const headerNumber = (
	headers: Readonly<Record<string, unknown>> | undefined,
	name: string,
): number | undefined => {
	const raw = headerString(headers, name);
	if (raw === undefined) return undefined;
	const parsed = Number(raw);
	return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined;
};

/** `retry-after` as core reads it, which is for its date: of numbers core takes whole seconds only. */
const retryAfterDate = (headers: Readonly<Record<string, unknown>> | undefined) =>
	Result.getSuccess(Headers.parseRetryAfter(headerString(headers, "retry-after") ?? ""));

/**
 * Whether a 403 with these headers says "too often" rather than "you may not":
 * GitHub advised a delay, or named a `retry-after` date that is already past.
 */
export const saysTooOften = (
	headers: Readonly<Record<string, unknown>> | undefined,
	retryAfterMillis: number | undefined,
): boolean => retryAfterMillis !== undefined || Option.isSome(retryAfterDate(headers));

/**
 * How long GitHub asked us to wait, in milliseconds, or `undefined` when it
 * did not ask.
 *
 * @remarks
 * Two mechanisms, checked in GitHub's own order of specificity:
 *
 * 1. `retry-after` — seconds, or the HTTP date to wait for, sent for secondary
 *    rate limits and abuse detection. Authoritative when present, except for a
 *    date that is not in the future: that says our clock is ahead of GitHub's,
 *    or that the wait is over, and is no advice on how long to wait.
 * 2. `x-ratelimit-remaining: 0` plus `x-ratelimit-reset` — the primary rate
 *    limit, where the reset is an absolute epoch **second**. Only meaningful
 *    when the budget is actually exhausted: every successful response carries a
 *    reset header too, and treating that as a delay would make every call look
 *    rate-limited.
 *
 * `nowMillis` is a parameter rather than a `Date.now()` read so this stays pure
 * and so a test can pin it.
 */
export const retryAfterMillisFrom = (
	headers: Readonly<Record<string, unknown>> | undefined,
	nowMillis: number,
): number | undefined => {
	const retryAfterSeconds = headerNumber(headers, "retry-after");
	if (retryAfterSeconds !== undefined && retryAfterSeconds >= 0) {
		return retryAfterSeconds * 1000;
	}
	const retryAfter = retryAfterDate(headers);
	if (Option.isSome(retryAfter)) {
		const left = Duration.toMillis(Headers.retryAfterDelay(retryAfter.value, nowMillis));
		if (left > 0) return left;
	}
	const remaining = headerNumber(headers, "x-ratelimit-remaining");
	const reset = headerNumber(headers, "x-ratelimit-reset");
	if (remaining !== undefined && remaining <= 0 && reset !== undefined) {
		return Math.max(0, reset * 1000 - nowMillis);
	}
	return undefined;
};
