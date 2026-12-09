import { assert, describe, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { CONTINUATION, feed, flush, make, splitLines } from "../src/internal/cappedLines.js";

/** Every line a splitter of `limit` emits for `chunks`, the last line flushed. */
const split = (limit: number, chunks: ReadonlyArray<string>): Array<string> => {
	const state = make(limit);
	return [...chunks.flatMap((chunk) => feed(state, chunk)), ...flush(state)];
};

const C = CONTINUATION;

describe("cappedLines", () => {
	it("splits at LF, CRLF and a lone CR, keeping empty lines, as core's splitLines does", () => {
		assert.deepStrictEqual(split(100, ["a\nb\r\nc\rd\n\ne"]), ["a", "b", "c", "d", "", "e"]);
		assert.deepStrictEqual(split(100, ["a\n"]), ["a"]);
		assert.deepStrictEqual(split(100, ["\n"]), [""]);
	});

	it("reads a CRLF split across two chunks as one break, and a CR then text as two lines", () => {
		assert.deepStrictEqual(split(100, ["a\r", "\nb"]), ["a", "b"]);
		assert.deepStrictEqual(split(100, ["a\r", "b"]), ["a", "b"]);
		assert.deepStrictEqual(split(100, ["a\r", "", "\nb"]), ["a", "b"]);
		assert.deepStrictEqual(split(100, ["a\r", "\n\nb"]), ["a", "", "b"]);
	});

	it("joins a line written across chunks", () => {
		assert.deepStrictEqual(split(100, ["ab", "cd", "e\nf", "g"]), ["abcde", "fg"]);
	});

	it("keeps a line of exactly the limit whole, and cuts one past it into marked pieces", () => {
		assert.deepStrictEqual(split(4, ["abcd\n"]), ["abcd"]);
		assert.deepStrictEqual(split(4, ["abcde\n"]), ["abcd", `${C}e`]);
		assert.deepStrictEqual(split(4, ["abcdefgh\nx"]), ["abcd", `${C}efgh`, "x"]);
		assert.deepStrictEqual(split(4, ["ab", "cdef", "ghij", "k"]), ["abcd", `${C}efgh`, `${C}ijk`]);
		// The line after a cut one is not a continuation.
		assert.deepStrictEqual(split(2, ["abc\nde\n"]), ["ab", `${C}c`, "de"]);
	});

	it("never holds more than the limit for a line however long it grows", () => {
		const state = make(8);
		let emitted = 0;
		for (let i = 0; i < 10_000; i++) {
			for (const line of feed(state, "x".repeat(37))) {
				assert.isAtMost(line.length, 8 + C.length);
				emitted += line.replace(C, "").length;
			}
			assert.isAtMost(state.pending.length, 8);
		}
		emitted += flush(state).reduce((total, line) => total + line.replace(C, "").length, 0);
		assert.strictEqual(emitted, 370_000);
	});

	it("never separates a surrogate pair at a cut", () => {
		const face = "\u{1F600}";
		// "ab" then a pair straddling the 3-unit limit: the cut falls one short.
		const pieces = split(3, [`ab${face}cd`]);
		assert.deepStrictEqual(pieces, ["ab", `${C}${face}c`, `${C}d`]);
		// The same when the pair's halves arrive in different chunks of text.
		assert.deepStrictEqual(split(3, ["ab\uD83D", "\uDE00cd"]), ["ab", `${C}${face}c`, `${C}d`]);
		for (const line of split(5, [face.repeat(50)])) {
			assert.isTrue(line.isWellFormed(), JSON.stringify(line));
		}
		// The smallest limit still makes progress over a run of pairs.
		assert.deepStrictEqual(split(1, [face.repeat(2)]), [face, `${C}${face}`]);
	});

	it.effect("under the limit, splits every chunking of a text exactly as core's splitLines does", () =>
		Effect.gen(function* () {
			const text = "a\r\nb\rc\n\nd\r\r\ne\n\r\nf\r";
			for (let size = 1; size <= text.length; size++) {
				const chunks: Array<string> = [];
				for (let at = 0; at < text.length; at += size) chunks.push(text.slice(at, at + size));
				const core = yield* Stream.fromIterable(chunks).pipe(Stream.splitLines, Stream.runCollect);
				assert.deepStrictEqual(split(100, chunks), [...core], `chunk size ${size}`);
			}
		}),
	);

	it.effect("as a stream transform, flushes the last line at the end", () =>
		Effect.gen(function* () {
			const lines = yield* Stream.make("abc", "de\nfg").pipe(splitLines(3), Stream.runCollect);
			assert.deepStrictEqual(lines, ["abc", `${C}de`, "fg"]);
		}),
	);
});
