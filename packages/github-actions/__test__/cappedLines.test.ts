// `ActionLogger.command`'s use of `@effected/source`'s `LineSplitter`, whose own tests hold the split and the cut: the
// mark on a cut line's later pieces, and the last line at the end of the stream.
import { assert, describe, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { CONTINUATION, splitLines } from "../src/internal/cappedLines.js";

const C = CONTINUATION;

describe("cappedLines.splitLines", () => {
	it.effect("marks each later piece of a cut line, and flushes the last line at the end", () =>
		Effect.gen(function* () {
			const lines = yield* Stream.make("abc", "de\nfg").pipe(splitLines(3), Stream.runCollect);
			assert.deepStrictEqual(lines, ["abc", `${C}de`, "fg"]);
		}),
	);

	it.effect("splits as core's splitLines does under the limit", () =>
		Effect.gen(function* () {
			const chunks = ["a\r", "\nb\rc\n\nd\r", "\r\ne"];
			const core = yield* Stream.fromIterable(chunks).pipe(Stream.splitLines, Stream.runCollect);
			assert.deepStrictEqual(yield* Stream.fromIterable(chunks).pipe(splitLines(100), Stream.runCollect), [...core]);
		}),
	);
});
