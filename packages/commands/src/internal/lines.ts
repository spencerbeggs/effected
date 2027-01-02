// `Run.stream`'s line splitter: `@effected/source`'s bounded one over the raw bytes, in place of core's
// `Stream.splitLines`, which holds a line until its break arrives however long it grows. The bytes are counted before
// decoding, as the collected `Run` members count `maxOutputBytes`, and an over-long line fails typed, as an overflow
// there does.
import * as LineSplitter from "@effected/source/LineSplitter";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { OutputTooLargeError } from "./capture.js";

/**
 * Split a byte stream into decoded lines, failing with `OutputTooLargeError` the moment a line passes `limit` bytes, before
 * those bytes are kept, so the bytes held for one line never outgrow the limit whatever the child writes. The lines
 * completed before the over-long one are emitted first.
 */
export const boundedLines =
	(limit: number) =>
	<E, R>(self: Stream.Stream<Uint8Array, E, R>): Stream.Stream<string, E | OutputTooLargeError, R> =>
		Stream.mapAccum(
			self,
			// No `head`: the error holds none of what the child wrote.
			() => LineSplitter.bytes({ limit, overflow: "fail" }),
			(splitter, chunk: Uint8Array) => [splitter, splitter.push(chunk)] as const,
			{ onHalt: (splitter) => splitter.flush() },
		).pipe(
			Stream.mapEffect((element) =>
				typeof element === "string"
					? Effect.succeed(element)
					: Effect.fail(new OutputTooLargeError({ limit, line: true })),
			),
		);
