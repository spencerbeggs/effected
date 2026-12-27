// @module-tag property
// `LineSplitter` against an oracle that shares no code with it, a regular-expression split of the whole text, over
// random streams, random chunks and random limits. The fixed cases are in `LineSplitter.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import type { ChunkSplitter } from "../src/index.js";
import { LineSplitter } from "../src/index.js";

const encoder = new TextEncoder();
const FACE = String.fromCodePoint(0x1f600);
const C = "> ";

const ALPHABET = ["a", "b", "cde", "\n", "\r", "\r\n", "\u00e9", "\u4e2d", FACE, "\u2028"] as const;
const stream = Arbitrary.array(Arbitrary.schema(Schema.Literals(ALPHABET)), { maxLength: 40 }).pipe(
	Arbitrary.map((pieces) => pieces.join("")),
);
const sizes = Arbitrary.array(Arbitrary.schema(Schema.Literals([0, 1, 2, 3, 5, 8, 13])), {
	minLength: 1,
	maxLength: 8,
});
const limit = Arbitrary.schema(Schema.Literals([0, 1, 2, 3, 4, 5, 7, 12, 64]));

/** The whole stream cut into chunks of `sizes`, taken in turn. */
const chunksOf = <Chunk extends string | Uint8Array>(whole: Chunk, lengths: ReadonlyArray<number>): Array<Chunk> => {
	const out: Array<Chunk> = [];
	for (let at = 0, turn = 0; at < whole.length; turn++) {
		// A turn of nothing but empty chunks would never end.
		const size = turn % (lengths.length + 1) === lengths.length ? 1 : (lengths[turn % (lengths.length + 1)] ?? 1);
		out.push(whole.slice(at, at + size) as Chunk);
		at += size;
	}
	return out;
};

const drain = <Chunk, Line>(splitter: ChunkSplitter<Chunk, Line>, chunks: Iterable<Chunk>): Array<Line> => {
	const out: Array<Line> = [];
	for (const chunk of chunks) out.push(...splitter.push(chunk));
	out.push(...splitter.flush());
	return out;
};

const oracle = (text: string): Array<string> => {
	const lines = text.split(/\r\n|\r|\n/);
	if (lines.at(-1) === "") lines.pop();
	return lines;
};

const options = {
	arbitrary: { runs: Depth.pick({ sample: 2_000, full: 40_000 }), size: 40 },
	timeout: Depth.pick({ sample: 10_000, full: 120_000 }),
};

describe("LineSplitter — property", () => {
	it.prop(
		"drop keeps the lines within the limit and reports each other one in its place",
		[stream, sizes, limit],
		([text, lengths, max]) => {
			const over = { _tag: "LineOverflow", head: "", limit: max } as const;
			const expected = (length: (line: string) => number) =>
				oracle(text).map((line) => (length(line) > max ? over : line));
			assert.deepStrictEqual(
				drain(LineSplitter.text({ limit: max, overflow: "drop" }), chunksOf(text, lengths)),
				expected((line) => line.length),
			);
			assert.deepStrictEqual(
				drain(LineSplitter.bytes({ limit: max, overflow: "drop" }), chunksOf(encoder.encode(text), lengths)),
				expected((line) => encoder.encode(line).length),
			);
		},
		options,
	);

	it.prop(
		"fail is drop, up to the first report",
		[stream, sizes, limit],
		([text, lengths, max]) => {
			const chunks = chunksOf(text, lengths);
			const dropped = drain(LineSplitter.text({ limit: max, overflow: "drop" }), chunks);
			const report = dropped.findIndex((line) => typeof line !== "string");
			assert.deepStrictEqual(
				drain(LineSplitter.text({ limit: max, overflow: "fail" }), chunks),
				report === -1 ? dropped : dropped.slice(0, report + 1),
			);
		},
		options,
	);

	it.prop(
		"truncate loses nothing, separates no character, and cuts only a line past the limit",
		[stream, sizes, limit],
		([text, lengths, max]) => {
			const check = (pieces: ReadonlyArray<string>, most: number, length: (piece: string) => number) => {
				const lines: Array<string> = [];
				for (const piece of pieces) {
					const continued = piece.startsWith(C);
					const part = continued ? piece.slice(C.length) : piece;
					assert.isTrue(part.isWellFormed());
					assert.isAtMost(length(part), most);
					if (continued) {
						assert.isNotEmpty(part);
						lines.push((lines.pop() ?? assert.fail("a continuation of nothing")) + part);
						assert.isAbove(length(lines.at(-1) ?? ""), most);
					} else lines.push(part);
				}
				assert.deepStrictEqual(lines, oracle(text));
			};
			const cut = { limit: max, overflow: "truncate", continuation: C } as const;
			check(drain(LineSplitter.text(cut), chunksOf(text, lengths)), Math.max(2, max), (piece) => piece.length);
			check(
				drain(LineSplitter.bytes(cut), chunksOf(encoder.encode(text), lengths)),
				Math.max(4, max),
				(piece) => encoder.encode(piece).length,
			);
		},
		options,
	);
});
