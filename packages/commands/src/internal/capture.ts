import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";

/**
 * Raised when a captured stream exceeds its byte budget.
 *
 * @remarks
 * Internal and never exported from the package: `Run` maps it to the public
 * `CommandOutputError`. `Data.TaggedError` is appropriate precisely because it
 * is an in-process signal, not a contract. It holds the limit and none of the
 * captured bytes, so one that leaves `Run` unclassified is inert.
 */
export class OutputTooLargeError extends Data.TaggedError("OutputTooLargeError")<{
	readonly limit: number;
	/** Set when the limit is `Run.stream`'s per-line `maxLineBytes` rather than a captured stream's `maxOutputBytes`. */
	readonly line?: boolean;
}> {
	override get message(): string {
		const what = this.line === true ? "streamed line" : "captured output";
		return `@effected/commands: a child's ${what} passed its ${this.limit}-byte limit, and the run's failure left it unclassified; nothing captured is kept here`;
	}
}

/**
 * Collects a byte stream into a string, failing once more than `limit` bytes
 * have arrived.
 *
 * @remarks
 * The budget is enforced **during** accumulation, not after: checking the
 * length of an already-collected string would mean the memory was already
 * spent, which is the exact failure the budget exists to prevent. Counting is
 * on raw bytes, before decoding, because bytes are what the process actually
 * produced.
 */
export const collectBounded = (
	stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
	limit: number,
): Effect.Effect<string, PlatformError.PlatformError | OutputTooLargeError> =>
	Effect.flatMap(bounded(stream, limit), (checked) => Stream.mkString(Stream.decodeText(checked)));

/**
 * Collects a byte stream into one `Uint8Array`, failing once more than
 * `limit` bytes have arrived — `collectBounded` without the decode, for output
 * that is data rather than text.
 */
export const collectBoundedBytes = (
	stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
	limit: number,
): Effect.Effect<Uint8Array, PlatformError.PlatformError | OutputTooLargeError> =>
	Effect.gen(function* () {
		const chunks = yield* Stream.runCollect(yield* bounded(stream, limit));
		const joined = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
		let offset = 0;
		for (const chunk of chunks) {
			joined.set(chunk, offset);
			offset += chunk.length;
		}
		return joined;
	});

/**
 * Reads a byte stream to its end and answers its text when it held at most `limit` bytes, or `""` when it held more.
 *
 * @remarks
 * For a run whose answer is how the child ended: output past the budget is no failure, and is never kept. What had been
 * kept goes too, rather than staying as a head: a head cut at a byte count can end inside a secret, which redaction by
 * value would then miss.
 */
export const collectOrDrop = <E, R>(
	stream: Stream.Stream<Uint8Array, E, R>,
	limit: number,
): Effect.Effect<string, E, R> =>
	Effect.suspend(() => {
		let kept: Array<Uint8Array> = [];
		let seen = 0;
		return Effect.flatMap(
			Stream.runForEach(stream, (chunk) =>
				Effect.sync(() => {
					seen += chunk.length;
					if (seen > limit) kept = [];
					else kept.push(chunk);
				}),
			),
			() => Stream.mkString(Stream.decodeText(Stream.fromIterable(kept))),
		);
	});

/** `stream`, failing with `OutputTooLargeError` the moment more than `limit` bytes have passed through it. */
const bounded = (
	stream: Stream.Stream<Uint8Array, PlatformError.PlatformError>,
	limit: number,
): Effect.Effect<Stream.Stream<Uint8Array, PlatformError.PlatformError | OutputTooLargeError>> =>
	Effect.map(Ref.make(0), (seen) =>
		Stream.mapEffect(stream, (chunk) =>
			Effect.flatMap(
				Ref.updateAndGet(seen, (total) => total + chunk.length),
				(total) => (total > limit ? Effect.fail(new OutputTooLargeError({ limit })) : Effect.succeed(chunk)),
			),
		),
	);
