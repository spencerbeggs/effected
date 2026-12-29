import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import type { HttpIncomingMessage } from "effect/http";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Stream from "effect/Stream";
import { HttpBodyDecodeError } from "./HttpBodyDecodeError.js";
import { HttpBodyTooLargeError } from "./HttpBodyTooLargeError.js";
import { Attr } from "./internal/telemetry.js";

/**
 * Options for {@link ResponseBody.readLimited} and {@link ResponseBody.readLimitedText}.
 *
 * @public
 */
export interface ResponseBodyReadOptions {
	/**
	 * The most bytes the body may hold: a count, a `bigint`, a core `ByteSize`
	 * or a string such as `"1 MiB"` or `"64KiB"`.
	 */
	readonly maxBytes: ByteSize.Input;
}

// Core's rule (`parseContentLength` in effect/http's internal httpBody), parsed as a bigint so a value past
// Number.MAX_SAFE_INTEGER still compares exactly against the cap instead of being dropped.
const declaredLength = (header: string | undefined): bigint | undefined =>
	header !== undefined && /^\d+$/.test(header) ? BigInt(header) : undefined;

const utf8 = new TextDecoder("utf-8", { fatal: true });

// The cap is resolved by the caller, inside its span, so an invalid `maxBytes` dies there.
const read = <E>(
	message: HttpIncomingMessage.HttpIncomingMessage<E>,
	limit: ByteSize.ByteSize,
): Effect.Effect<Uint8Array, E | HttpBodyTooLargeError> => {
	const maxBytes = Number(limit);
	const declared = declaredLength(message.headers["content-length"]);
	if (declared !== undefined && declared > limit) {
		return Effect.fail(HttpBodyTooLargeError.make({ maxBytes, reason: "declared", declaredBytes: Number(declared) }));
	}
	const body: Stream.Stream<Uint8Array, E | HttpBodyTooLargeError> = message.stream;
	return Stream.mkUint8Array(
		Stream.limitBytes(body, limit, () => Stream.fail(HttpBodyTooLargeError.make({ maxBytes, reason: "streamed" }))),
	);
};

/** The `_tag` of a tagged value: a name written in code, never text that came with the message. */
const tagOf = (value: unknown): string | undefined =>
	Predicate.hasProperty(value, "_tag") && typeof value._tag === "string" ? value._tag : undefined;

/** What a read's span ends with in place of an error this package did not make: its tag, and its reason's tag. */
class BodyReadFailure extends Error {
	declare readonly reason?: { readonly _tag: string };
	constructor(error: unknown) {
		const reason = Predicate.hasProperty(error, "reason") ? tagOf(error.reason) : undefined;
		super(`the message body could not be read${reason === undefined ? "" : ` (${reason})`}`);
		this.name = tagOf(error) ?? (error instanceof Error ? error.name : "Error");
		if (reason !== undefined) this.reason = { _tag: reason };
	}
}

/**
 * Keeps the message out of the span that reads it: the body, and a stream's error, which for core's messages holds the
 * live request and its `authorization` header. The caller still receives both. This package's own errors hold neither.
 */
const veiled = SpanVeil.veil((error) =>
	Result.getOrElse(
		Result.try(() =>
			error instanceof HttpBodyTooLargeError || error instanceof HttpBodyDecodeError
				? error
				: new BodyReadFailure(error),
		),
		// Reading a custom failure can throw (a getter, a proxy), and that must not become the failure the caller gets.
		() => new BodyReadFailure(undefined),
	),
);

// Resolves and records the cap on the current span.
const limitOf = (options: ResponseBodyReadOptions): Effect.Effect<ByteSize.ByteSize> =>
	Effect.sync(() => ByteSize.fromInputUnsafe(options.maxBytes)).pipe(
		Effect.tap((limit) => Effect.annotateCurrentSpan(Attr.maxBytes, Number(limit))),
	);

/**
 * Bounded reads of an HTTP message body: the whole body, refused once it
 * passes a byte cap.
 *
 * @remarks
 * Core's `HttpClientResponse` reads a body whole (`text`, `json`,
 * `arrayBuffer`) with no limit. Core's `HttpIncomingMessage.MaxBodySize`
 * bounds only the server side (`HttpServerRequest`, multipart, the
 * decompression middleware); no client response reads it. So a body from a
 * third party, a JWKS, a checksum file or a download, is read through this
 * instead.
 *
 * Every read takes any `HttpIncomingMessage`, so an `HttpClientResponse`
 * and an `HttpServerRequest` alike, and keeps the message's own stream error
 * (`HttpClientError` for a client response) in its error channel beside
 * {@link HttpBodyTooLargeError}. There is no `node:` import, so it runs on
 * Cloudflare Workers.
 *
 * The span of a read never holds the body, nor the stream's own error, whose
 * request can carry an `authorization` header: a failed one ends with a
 * stand-in that names the error's tag and its reason's tag, or neither when
 * reading the error throws. The caller
 * receives the body and the error unchanged.
 *
 * @public
 */
export class ResponseBody {
	private constructor() {}

	/**
	 * Read the whole body of `message` as bytes, refusing a body over
	 * `options.maxBytes`.
	 *
	 * @remarks
	 * Two checks, in order:
	 *
	 * - A `content-length` header of decimal digits only that names more than
	 *   the cap fails with reason `"declared"` before the body is touched. A
	 *   malformed header (a sign, a fraction, an exponent, a list, spaces) is
	 *   ignored, as core ignores it: the streamed check still bounds the read.
	 * - The body stream is counted as it arrives, by core's
	 *   `Stream.limitBytes`, and the read stops at the chunk that takes the
	 *   total past the cap, failing with reason `"streamed"`. A missing or
	 *   understated `content-length` cannot let the body grow past the cap,
	 *   and no chunk after that one is pulled.
	 *
	 * A body exactly `maxBytes` long is read in full. The cap counts the
	 * bytes the stream yields: a client that decompresses (fetch does)
	 * counts decoded bytes, while the header counts the bytes on the wire.
	 * An invalid `maxBytes` (negative, fractional, not a size) is a defect.
	 *
	 * A `"declared"` refusal leaves the response open, since nothing touched its
	 * stream: run the request in a scope of its own (`HttpClient.withScope` under
	 * `Effect.scoped`) to end it.
	 *
	 * The body is read from `message.stream`, so an absent body fails as that
	 * stream does: core's `HttpClientResponse` fails a response with no body
	 * (a `204`, a `HEAD`) with an `HttpClientError` whose reason is
	 * `EmptyBodyError`. An empty body that is present reads as no bytes.
	 */
	static readonly readLimited: <E>(
		message: HttpIncomingMessage.HttpIncomingMessage<E>,
		options: ResponseBodyReadOptions,
	) => Effect.Effect<Uint8Array, E | HttpBodyTooLargeError> = SpanVeil.unveiled(
		Effect.fn("effected.http.ResponseBody.readLimited")(function* <E>(
			message: HttpIncomingMessage.HttpIncomingMessage<E>,
			options: ResponseBodyReadOptions,
		) {
			return yield* read(message, yield* limitOf(options));
		}, veiled),
	);

	/**
	 * Read the whole body of `message` as UTF-8 text, refusing a body over
	 * `options.maxBytes`.
	 *
	 * @remarks
	 * {@link ResponseBody.readLimited}, then a strict UTF-8 decode: a malformed
	 * byte sequence fails with {@link HttpBodyDecodeError} instead of
	 * becoming U+FFFD. A leading byte order mark is dropped. The cap counts
	 * bytes, not characters.
	 */
	static readonly readLimitedText: <E>(
		message: HttpIncomingMessage.HttpIncomingMessage<E>,
		options: ResponseBodyReadOptions,
	) => Effect.Effect<string, E | HttpBodyTooLargeError | HttpBodyDecodeError> = SpanVeil.unveiled(
		Effect.fn("effected.http.ResponseBody.readLimitedText")(function* <E>(
			message: HttpIncomingMessage.HttpIncomingMessage<E>,
			options: ResponseBodyReadOptions,
		) {
			const bytes = yield* read(message, yield* limitOf(options));
			return yield* Effect.try({
				try: () => utf8.decode(bytes),
				catch: (cause) => HttpBodyDecodeError.make({ cause }),
			});
		}, veiled),
	);
}
