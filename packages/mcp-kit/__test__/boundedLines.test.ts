// The test clients' bounded stdout splitter (src/internal/boundedLines.ts): the same lines as core's
// `Stream.splitLines` under every chunking, and a line past the limit reported once. `@effected/source`'s own tests hold
// the splitter behind it.
// `McpProcess.test.ts` and `McpHarness.test.ts` hold what each client does with an overflow.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { OVERFLOW_HEAD, isOverflow, splitLines } from "../src/internal/boundedLines.js";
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
			const atCap = "x".repeat(MAX_FRAME_LENGTH);
			const lines = yield* Stream.runCollect(splitLines()(Stream.make(atCap, "\n", `${atCap}x\nok\n`)));
			assert.strictEqual(lines.length, 3);
			assert.strictEqual(lines[0], atCap);
			assert.isTrue(isOverflow(lines[1] ?? ""));
			assert.strictEqual(lines[2], "ok");
		}),
	);
});

describe("boundedLines' overflow", () => {
	it.effect("is one report with the start of the line, and reading resumes at the next line", () =>
		Effect.gen(function* () {
			const lines = yield* Stream.make("ok\n", "y".repeat(600), "y".repeat(600), "\r", "\nnext").pipe(
				splitLines(1000),
				Stream.runCollect,
			);
			assert.deepStrictEqual(lines, [
				"ok",
				{ _tag: "LineOverflow", head: "y".repeat(OVERFLOW_HEAD), limit: 1000 },
				"next",
			]);
		}),
	);
});
