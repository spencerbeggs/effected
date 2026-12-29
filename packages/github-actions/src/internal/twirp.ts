// The Twirp JSON client the Actions results backend speaks.
//
// The cache, artifact and blob-store protocols are the same transport with a
// different service segment, so the RPC, the conflict sentinel and the retry
// policy live here once. Generic over nothing at all: each caller maps a
// `TwirpFailure` into its own typed error, because the failure a caller
// reports is about *its* operation, not about HTTP.

import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import type * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import { countingRetries } from "./outbound.js";

/**
 * Returned instead of a failure when the backend answers HTTP 409.
 *
 * @remarks
 * A conflict means "this already exists", which is a success for a save and a
 * miss for a lookup — two different answers that the *caller* has to choose
 * between, so the transport hands back a sentinel rather than deciding.
 *
 * @internal
 */
export const CONFLICT: unique symbol = Symbol.for("@effected/github-actions/twirp/conflict");

/** A decoded body, or {@link CONFLICT}. @internal */
export type TwirpResult<T> = T | typeof CONFLICT;

/**
 * Why an RPC did not produce a body.
 *
 * @remarks
 * Structural rather than a formatted string. The predecessor decided
 * retryability by testing the *message* for `"HTTP 503"` and `"ECONNRESET"`,
 * which makes a reworded message a silent policy change.
 *
 * @internal
 */
export interface TwirpFailure {
	/** The RPC that failed, e.g. `CreateCacheEntry`. */
	readonly method: string;
	/**
	 * `transport` — the request never completed. `timeout` — the attempt had no
	 * complete answer within its per-attempt bound. `status` — the backend
	 * answered with a status the protocol has no meaning for. `malformed` — it
	 * answered 2xx with something that is not JSON.
	 */
	readonly kind: "transport" | "timeout" | "status" | "malformed";
	/** The status, when there was one. */
	readonly status?: number | undefined;
	/** The underlying failure, preserved structurally. */
	readonly cause?: unknown;
	/** The per-attempt bound that ran out, for a `timeout`. */
	readonly after?: Duration.Duration | undefined;
}

/**
 * The error fields a {@link TwirpFailure} contributes to a caller's own error
 * class — the cache, artifact and blob-store errors all carry `reason`,
 * `status`, `detail` and `cause` under the same names, so each spreads this
 * and adds its own identifier.
 *
 * @internal
 */
export const twirpFailureFields = (
	failure: TwirpFailure,
):
	| { readonly reason: "refused"; readonly detail: string; readonly status?: number }
	| { readonly reason: "unreachable"; readonly detail: string; readonly cause?: unknown } =>
	failure.kind === "status"
		? {
				reason: "refused",
				detail: failure.method,
				...(failure.status === undefined ? {} : { status: failure.status }),
			}
		: {
				reason: "unreachable",
				detail:
					failure.kind === "timeout" && failure.after !== undefined
						? `${failure.method} did not answer within ${Duration.format(failure.after)}`
						: `${failure.method} did not answer with a Twirp body`,
				...(failure.cause === undefined ? {} : { cause: failure.cause }),
			};

/**
 * Whether retrying could plausibly help.
 *
 * @remarks
 * A transport fault or a timed-out attempt never completed, so nothing was observed; `408`, `429` and
 * `5xx` are the backend saying "later". Everything else — a `400`, a `403`, a
 * body that is not JSON — is the backend saying "never", and retrying it four
 * times only makes a broken call take half a minute to fail.
 *
 * @internal
 */
export const isRetryable = (failure: TwirpFailure): boolean => {
	if (failure.kind === "transport" || failure.kind === "timeout") {
		return true;
	}
	if (failure.kind === "malformed" || failure.status === undefined) {
		return false;
	}
	return failure.status >= 500 || failure.status === 408 || failure.status === 429;
};

/** How many times a retryable RPC is retried before giving up. */
const RETRIES = 4;

/**
 * The default bound on ONE attempt of an RPC: the request, the response
 * headers and the JSON body together.
 *
 * @remarks
 * The results backend answers in well under a second, and every RPC body is
 * a few hundred bytes, so thirty seconds only ever trips on a connection that
 * was accepted and never answered. Without it such an attempt fails only when
 * the HTTP client gives up, which on `FetchHttpClient` is Node's five-minute
 * headers timeout, and the retries multiply that. A timed-out attempt is
 * retried like a transport fault.
 *
 * @internal
 */
export const TWIRP_ATTEMPT_TIMEOUT: Duration.Duration = Duration.seconds(30);

/**
 * A Twirp RPC: `POST <baseUrl>twirp/<service>/<method>` with a JSON body.
 *
 * @remarks
 * Retry is applied **here**, not by each caller, so no protocol can be shipped
 * without it. A non-retryable failure never sleeps, which is what keeps the
 * ordinary failure tests clock-free.
 *
 * @internal
 */
export const twirpCall = (options: {
	readonly http: HttpClient.HttpClient;
	readonly baseUrl: string;
	readonly service: string;
	readonly token: Redacted.Redacted<string>;
	readonly method: string;
	readonly body: Record<string, unknown>;
	/** The bound on each attempt; {@link TWIRP_ATTEMPT_TIMEOUT} when absent. */
	readonly attemptTimeout?: Duration.Duration | undefined;
	/** How many times a retryable failure is retried; four when absent. */
	readonly retries?: number | undefined;
}): Effect.Effect<TwirpResult<unknown>, TwirpFailure> => {
	const { baseUrl, body, http, method, service, token } = options;
	const after = options.attemptTimeout ?? TWIRP_ATTEMPT_TIMEOUT;
	const attempt = Effect.gen(function* () {
		const request = HttpClientRequest.post(`${baseUrl}twirp/${service}/${method}`).pipe(
			// The runtime token is never declassified: `bearerToken` takes a
			// `Redacted` and renders it at the boundary itself.
			HttpClientRequest.bearerToken(token),
			HttpClientRequest.bodyJsonUnsafe(body),
		);
		const response = yield* http
			.execute(request)
			// Every kept cause is redacted: core's error holds the live request,
			// the runtime token's `authorization` header included, as a readable field.
			.pipe(
				Effect.mapError((cause): TwirpFailure => ({ method, kind: "transport", cause: HttpRedaction.cause(cause) })),
			);
		if (response.status === 409) {
			return CONFLICT;
		}
		if (response.status < 200 || response.status >= 300) {
			return yield* Effect.fail<TwirpFailure>({ method, kind: "status", status: response.status });
		}
		return yield* response.json.pipe(
			Effect.mapError((cause): TwirpFailure => ({ method, kind: "malformed", cause: HttpRedaction.cause(cause) })),
		);
	});

	// Each run after the first is one retry of the RPC, counted in the outbound HTTP family.
	return countingRetries("POST", attempt, (counted) =>
		counted.pipe(
			// Time comes from the fiber's `Clock`, so a `TestClock` drives it.
			Effect.timeoutOrElse({
				duration: after,
				orElse: () => Effect.fail<TwirpFailure>({ method, kind: "timeout", after }),
			}),
			Effect.retry({
				schedule: Schedule.exponential("3 seconds", 1.5),
				times: options.retries ?? RETRIES,
				while: isRetryable,
			}),
		),
	);
};

/**
 * Read a Twirp JSON field under either spelling.
 *
 * @remarks
 * The backend is an internal GitHub protocol reverse-engineered from
 * `actions/toolkit`, and the two halves of it do not agree: protobuf JSON emits
 * `signedUploadUrl` while the cache RPCs have been observed emitting
 * `signed_upload_url`. Reading both costs one function and removes a class of
 * failure that presents as "the cache silently never hits".
 *
 * @internal
 */
export const field = (body: unknown, name: string): unknown => {
	if (typeof body !== "object" || body === null) {
		return undefined;
	}
	const record = body as Record<string, unknown>;
	const snake = name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
	return record[name] ?? record[snake];
};

/** {@link field}, as a string, or `undefined` when absent or empty. @internal */
export const stringField = (body: unknown, name: string): string | undefined => {
	const value = field(body, name);
	return typeof value === "string" && value !== "" ? value : undefined;
};

/** Whether a Twirp response carries `ok: true`. @internal */
export const isOk = (body: unknown): boolean => field(body, "ok") === true;
