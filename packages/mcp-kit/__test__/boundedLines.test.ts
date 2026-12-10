// The test clients' bounded stdout splitter (src/internal/boundedLines.ts): the same lines as core's
// `Stream.splitLines` under every chunking, and a line past the limit reported once, at once, and never held whole.
// `McpProcess.test.ts` and `McpHarness.test.ts` hold what each client does with an overflow.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import type { LineOverflow } from "../src/internal/boundedLines.js";
import { OVERFLOW_HEAD, feed, flush, isOverflow, make, splitLines } from "../src/internal/boundedLines.js";
import { MAX_FRAME_LENGTH } from "../src/internal/StdinFrames.js";

/** Every way to cut `text` into two or three chunks, plus one chunk per code unit. */
const chunkings = (text: string): ReadonlyArray<ReadonlyArray<string>> => {
	const out: Array<ReadonlyArray<string>> = [[text], [...text]];
	for (let i = 0; i <= text.length; i++) {
		out.push([text.slice(0, i), text.slice(i)]);
		for (let j = i; j <= text.length; j++) out.push([text.slice(0, i), text.slice(i, j), text.slice(j)]);
	}
	return out;
};

const TEXTS = [
	"",
	"a",
	"a\n",
	"a\nb",
	"a\r\nb\r\n",
	"a\rb\r",
	"\n\n",
	"\r\n\r\n",
	"a\r\r\nb",
	"one\ntwo\r\nthree\rfour",
];

describe("boundedLines.splitLines", () => {
	it.effect("splits every text into the lines core's Stream.splitLines does, however it is chunked", () =>
		Effect.gen(function* () {
			for (const text of TEXTS) {
				for (const chunks of chunkings(text)) {
					const core = yield* Stream.runCollect(Stream.splitLines(Stream.fromIterable(chunks)));
					const bounded = yield* Stream.runCollect(splitLines(64)(Stream.fromIterable(chunks)));
					assert.deepStrictEqual(bounded, core, JSON.stringify(chunks));
				}
			}
		}),
	);

	it.effect("defaults to core's stdio frame cap", () =>
		Effect.gen(function* () {
			assert.strictEqual(make().limit, MAX_FRAME_LENGTH);
			const atCap = "x".repeat(MAX_FRAME_LENGTH);
			const lines = yield* Stream.runCollect(splitLines()(Stream.make(atCap, "\n", `${atCap}x\nok\n`)));
			assert.strictEqual(lines.length, 3);
			assert.strictEqual(lines[0], atCap);
			assert.isTrue(isOverflow(lines[1] ?? ""));
			assert.strictEqual(lines[2], "ok");
		}),
	);
});

describe("boundedLines.feed", () => {
	it("a line exactly at the limit is a line; one code unit more is an overflow", () => {
		assert.deepStrictEqual(feed(make(4), "abcd\n"), ["abcd"]);
		const [overflow] = feed(make(4), "abcde\n");
		assert.deepStrictEqual(overflow, { _tag: "LineOverflow", head: "abcde", limit: 4 });
	});

	it("reports an endless line once, as soon as it passes the limit, and holds no more than the limit meanwhile", () => {
		const state = make(1000);
		const reported: Array<string | LineOverflow> = [];
		for (let i = 0; i < 5000; i++) {
			reported.push(...feed(state, "y".repeat(97)));
			assert.isAtMost(state.pending.length, state.limit);
		}
		assert.strictEqual(reported.length, 1);
		const [overflow] = reported;
		assert.isTrue(overflow !== undefined && isOverflow(overflow));
		if (overflow !== undefined && isOverflow(overflow)) assert.strictEqual(overflow.head, "y".repeat(OVERFLOW_HEAD));
		assert.strictEqual(state.pending, "");
		assert.deepStrictEqual(flush(state), [], "the dropped rest is never flushed as a line");
	});

	it("resumes at the dropped line's break, a CRLF split across chunks included", () => {
		const state = make(3);
		const out = [...feed(state, "abcdef\r"), ...feed(state, "\nnext\r\nok")];
		assert.strictEqual(out.length, 2);
		assert.isTrue(isOverflow(out[0] ?? ""));
		assert.isTrue(isOverflow(out[1] ?? ""), "next is over a limit of 3 too");
		assert.deepStrictEqual(flush(state), ["ok"]);
		const fresh = make(8);
		assert.deepStrictEqual(
			[...feed(fresh, "0123456789\r"), ...feed(fresh, "\nshort\n")].map((line) => (isOverflow(line) ? "!" : line)),
			["!", "short"],
		);
	});

	it("never ends a reported head on half a surrogate pair", () => {
		const [overflow] = feed(make(OVERFLOW_HEAD), `${"z".repeat(OVERFLOW_HEAD - 1)}\u{1F600}\u{1F600}\n`);
		assert.isTrue(overflow !== undefined && isOverflow(overflow));
		if (overflow !== undefined && isOverflow(overflow))
			assert.strictEqual(overflow.head, "z".repeat(OVERFLOW_HEAD - 1));
	});
});
