// The bounded line splitter: one table of streams cut at every place, and what each policy does with a line past the
// limit. `LineSplitter.property.test.ts` checks it against an independent splitter over random input, and
// `LineSplitter.hostile.test.ts` how it grows.

import { assert, describe, it } from "@effect/vitest";
import type { ChunkSplitter } from "../src/index.js";
import { LineSplitter } from "../src/index.js";

const encoder = new TextEncoder();
const BOM = String.fromCodePoint(0xfeff);
const FACE = String.fromCodePoint(0x1f600);
const [HIGH, LOW] = [FACE.charAt(0), FACE.charAt(1)];
const REPLACEMENT = String.fromCodePoint(0xfffd);

const drain = <Chunk, Line>(splitter: ChunkSplitter<Chunk, Line>, chunks: Iterable<Chunk>): Array<Line> => {
	const out: Array<Line> = [];
	for (const chunk of chunks) out.push(...splitter.push(chunk));
	out.push(...splitter.flush());
	return out;
};

/** Every way to cut a stream into two or three chunks, empty ones included, plus one chunk per unit. */
const chunkings = <Chunk extends string | Uint8Array>(whole: Chunk): ReadonlyArray<ReadonlyArray<Chunk>> => {
	const slice = (from: number, to: number) => whole.slice(from, to) as Chunk;
	const out: Array<ReadonlyArray<Chunk>> = [[whole], Array.from({ length: whole.length }, (_, i) => slice(i, i + 1))];
	for (let i = 0; i <= whole.length; i++) {
		for (let j = i; j <= whole.length; j++) out.push([slice(0, i), slice(i, j), slice(j, whole.length)]);
	}
	return out;
};

type Overflow = "fail" | "drop" | "truncate";

/** A splitter of either kind under a policy only known at run time; the overloads each take one kind of options. */
const textOf = (overflow: Overflow, limit: number, lineBreaks: "lsp" | "lf" = "lsp") =>
	overflow === "truncate"
		? LineSplitter.text({ limit, overflow, lineBreaks })
		: LineSplitter.text({ limit, overflow, lineBreaks });
const bytesOf = (overflow: Overflow, limit: number, lineBreaks: "lsp" | "lf" = "lsp") =>
	overflow === "truncate"
		? LineSplitter.bytes({ limit, overflow, lineBreaks })
		: LineSplitter.bytes({ limit, overflow, lineBreaks });

/** Each stream, its lines under the default breaks, and its lines when only LF ends one. */
const STREAMS: ReadonlyArray<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>]> = [
	["", [], []],
	["a", ["a"], ["a"]],
	["a\n", ["a"], ["a"]],
	["a\nb", ["a", "b"], ["a", "b"]],
	["\n", [""], [""]],
	["\n\n", ["", ""], ["", ""]],
	["a\r\nb\r\n", ["a", "b"], ["a\r", "b\r"]],
	["\r\n\r\n", ["", ""], ["\r", "\r"]],
	["a\rb\r", ["a", "b"], ["a\rb\r"]],
	["a\r\r\nb", ["a", "", "b"], ["a\r\r", "b"]],
	["a\n\rb", ["a", "", "b"], ["a", "\rb"]],
	["one\ntwo\r\nthree\rfour", ["one", "two", "three", "four"], ["one", "two\r", "three\rfour"]],
	[`\u00e9\n${FACE}\r\n\u4e2d`, ["\u00e9", FACE, "\u4e2d"], ["\u00e9", `${FACE}\r`, "\u4e2d"]],
	["a\u2028b\u0085c\n", ["a\u2028b\u0085c"], ["a\u2028b\u0085c"]],
];

describe("LineSplitter under the limit", () => {
	for (const [stream, lsp, lf] of STREAMS) {
		it(`splits ${JSON.stringify(stream)} the same however it is chunked`, () => {
			for (const overflow of ["fail", "drop", "truncate"] as const) {
				for (const lineBreaks of ["lsp", "lf"] as const) {
					const expected = [...(lineBreaks === "lsp" ? lsp : lf)];
					for (const chunks of chunkings(stream)) {
						assert.deepStrictEqual(
							drain<string, unknown>(textOf(overflow, 64, lineBreaks), chunks),
							expected,
							JSON.stringify(chunks),
						);
					}
					for (const chunks of chunkings(encoder.encode(stream))) {
						assert.deepStrictEqual(drain<Uint8Array, unknown>(bytesOf(overflow, 64, lineBreaks), chunks), expected);
					}
				}
			}
		});
	}

	it("ends a line at LF, CRLF and a bare CR unless told otherwise", () => {
		assert.deepStrictEqual(drain(LineSplitter.text({ limit: 9, overflow: "drop" }), ["a\rb"]), ["a", "b"]);
	});

	it("flush leaves nothing behind, and the splitter then starts a new line", () => {
		const splitter = LineSplitter.text({ limit: 9, overflow: "drop" });
		splitter.push("ab");
		assert.strictEqual(splitter.held, 2);
		assert.deepStrictEqual(splitter.flush(), ["ab"]);
		assert.strictEqual(splitter.held, 0);
		assert.deepStrictEqual(splitter.flush(), []);
		assert.deepStrictEqual(splitter.push("c\n"), ["c"]);
	});
});

describe("LineSplitter's limit", () => {
	it("counts UTF-16 code units of text and bytes of bytes, the break not counted", () => {
		const line = "\u00e9".repeat(4);
		const over = { _tag: "LineOverflow", head: "", limit: 7 } as const;
		assert.deepStrictEqual(drain(LineSplitter.text({ limit: 4, overflow: "drop" }), [`${line}\r\n`]), [line]);
		assert.deepStrictEqual(drain(LineSplitter.bytes({ limit: 8, overflow: "drop" }), [encoder.encode(`${line}\r\n`)]), [
			line,
		]);
		assert.deepStrictEqual(drain(LineSplitter.bytes({ limit: 7, overflow: "drop" }), [encoder.encode(line)]), [over]);
	});

	it("rounds a fraction down, takes zero as empty lines only, and never cuts at Infinity", () => {
		const [overflow] = LineSplitter.text({ limit: 2.9, overflow: "drop" }).push("abc");
		assert.deepStrictEqual(overflow, { _tag: "LineOverflow", head: "", limit: 2 });
		assert.deepStrictEqual(drain(LineSplitter.text({ limit: 0, overflow: "drop" }), ["\na\n\n"]), [
			"",
			{ _tag: "LineOverflow", head: "", limit: 0 },
			"",
		]);
		const long = "x".repeat(5000);
		for (const chunks of [[long], [...long]]) {
			assert.deepStrictEqual(
				drain(
					LineSplitter.bytes({ limit: Number.POSITIVE_INFINITY, overflow: "truncate" }),
					chunks.map((chunk) => encoder.encode(chunk)),
				),
				[long],
			);
		}
	});

	it("refuses NaN, which would bound nothing", () => {
		assert.throws(() => LineSplitter.text({ limit: Number.NaN, overflow: "drop" }), RangeError, "LineSplitter.text");
		assert.throws(() => LineSplitter.bytes({ limit: Number.NaN, overflow: "fail" }), RangeError, "LineSplitter.bytes");
	});

	it("never holds more than the limit for a line that never ends", () => {
		for (const overflow of ["fail", "drop", "truncate"] as const) {
			const text = textOf(overflow, 100);
			const bytes = bytesOf(overflow, 100);
			for (let i = 0; i < 1000; i++) {
				text.push("y".repeat(37));
				bytes.push(encoder.encode("y".repeat(37)));
				assert.isAtMost(text.held, 100);
				assert.isAtMost(bytes.held, 100);
			}
		}
	});
});

describe('LineSplitter with overflow "fail"', () => {
	it("emits the lines before the long one, reports it, and reads nothing more", () => {
		const splitter = LineSplitter.bytes({ limit: 4, overflow: "fail" });
		assert.deepStrictEqual(splitter.push(encoder.encode("ok\nabcd\nabcde\nno\n")), [
			"ok",
			"abcd",
			{ _tag: "LineOverflow", head: "", limit: 4 },
		]);
		assert.deepStrictEqual(splitter.push(encoder.encode("no\n")), []);
		assert.deepStrictEqual(splitter.flush(), []);
		assert.strictEqual(splitter.held, 0);
	});

	it("counts a line across its chunks and reports it before its break arrives", () => {
		const splitter = LineSplitter.text({ limit: 16, overflow: "fail" });
		assert.deepStrictEqual(splitter.push("a".repeat(8)), []);
		assert.deepStrictEqual(splitter.push("a".repeat(8)), []);
		assert.deepStrictEqual(splitter.push("a"), [{ _tag: "LineOverflow", head: "", limit: 16 }]);
	});
});

describe('LineSplitter with overflow "drop"', () => {
	const tagged = (lines: ReadonlyArray<string | { readonly _tag: string }>) =>
		lines.map((line) => (typeof line === "string" ? line : `<${line._tag}>`));

	it("reports a long line once, at once, and resumes at its break", () => {
		const splitter = LineSplitter.text({ limit: 8, overflow: "drop" });
		assert.deepStrictEqual(tagged(splitter.push("0123456789")), ["<LineOverflow>"]);
		assert.deepStrictEqual(splitter.push("0123456789"), []);
		assert.deepStrictEqual(splitter.push("01\r"), []);
		assert.deepStrictEqual(tagged(splitter.push("\nshort\r\nab")), ["short"]);
		assert.deepStrictEqual(splitter.flush(), ["ab"]);
	});

	it("never flushes the rest of a dropped line", () => {
		assert.deepStrictEqual(tagged(drain(LineSplitter.text({ limit: 2, overflow: "drop" }), ["abc", "de"])), [
			"<LineOverflow>",
		]);
	});

	it("quotes no more of the line than head asks for", () => {
		const headOf = (lines: ReadonlyArray<string | { readonly _tag: string; readonly head?: string }>) => {
			const [first] = lines;
			return typeof first === "string" ? assert.fail("a line, not an overflow") : first?.head;
		};
		for (const head of [0, 3, 6, 100]) {
			const expected = "abcdefgh".slice(0, head);
			const options = { limit: 4, overflow: "drop", head } as const;
			assert.strictEqual(headOf(drain(LineSplitter.text(options), ["ab", "cdefgh"])), expected);
			const chunks = ["ab", "cdefgh"].map((chunk) => encoder.encode(chunk));
			assert.strictEqual(headOf(drain(LineSplitter.bytes(options), chunks)), expected);
		}
		// Neither half of a character is quoted alone.
		const straddling = `${"z".repeat(3)}${FACE}${FACE}`;
		const cut = { limit: 4, overflow: "drop", head: 4 } as const;
		assert.strictEqual(headOf(LineSplitter.text(cut).push(straddling)), "zzz");
		assert.strictEqual(headOf(LineSplitter.bytes(cut).push(encoder.encode(straddling))), "zzz");
	});
});

describe('LineSplitter with overflow "truncate"', () => {
	const C = "> ";
	const text = (limit: number, chunks: ReadonlyArray<string>) =>
		drain(LineSplitter.text({ limit, overflow: "truncate", continuation: C }), chunks);
	const bytes = (limit: number, chunks: ReadonlyArray<string>) =>
		drain(
			LineSplitter.bytes({ limit, overflow: "truncate", continuation: C }),
			chunks.map((chunk) => encoder.encode(chunk)),
		);

	it("keeps a line of exactly the limit whole, and cuts one past it into marked pieces", () => {
		for (const split of [text, bytes]) {
			assert.deepStrictEqual(split(4, ["abcd\n"]), ["abcd"]);
			assert.deepStrictEqual(split(4, ["abcde\n"]), ["abcd", `${C}e`]);
			assert.deepStrictEqual(split(4, ["abcdefgh\nx"]), ["abcd", `${C}efgh`, "x"]);
			assert.deepStrictEqual(split(4, ["ab", "cdef", "ghij", "k"]), ["abcd", `${C}efgh`, `${C}ijk`]);
			// The line after a cut one is not a continuation.
			assert.deepStrictEqual(split(4, ["abcde\nde\n"]), ["abcd", `${C}e`, "de"]);
		}
		assert.deepStrictEqual(drain(LineSplitter.text({ limit: 2, overflow: "truncate" }), ["abc"]), ["ab", "c"]);
	});

	it("never separates a surrogate pair at a cut", () => {
		assert.deepStrictEqual(text(3, [`ab${FACE}cd`]), ["ab", `${C}${FACE}c`, `${C}d`]);
		// The same when the pair's halves arrive in different chunks.
		assert.deepStrictEqual(text(3, [`ab${HIGH}`, `${LOW}cd`]), ["ab", `${C}${FACE}c`, `${C}d`]);
		// The smallest limit still makes progress over a run of pairs.
		assert.deepStrictEqual(text(1, [FACE.repeat(2)]), [FACE, `${C}${FACE}`]);
	});

	it("never separates a UTF-8 sequence at a cut", () => {
		for (const character of ["\u00e9", "\u4e2d", FACE]) {
			for (let limit = 0; limit <= 9; limit++) {
				for (let lead = 0; lead <= 4; lead++) {
					const line = "a".repeat(lead) + character.repeat(5);
					const pieces = bytes(limit, [line]);
					assert.strictEqual(pieces.map((piece) => piece.replace(C, "")).join(""), line, `${character} at ${limit}`);
					for (const piece of pieces) {
						assert.isAtMost(encoder.encode(piece.replace(C, "")).length, Math.max(4, limit));
					}
				}
			}
		}
	});

	it("still makes progress over bytes that are no character at all", () => {
		const splitter = LineSplitter.bytes({ limit: 4, overflow: "truncate" });
		const lines = drain(splitter, [new Uint8Array(10).fill(0x80)]);
		assert.deepStrictEqual(lines, [REPLACEMENT.repeat(4), REPLACEMENT.repeat(4), REPLACEMENT.repeat(2)]);
	});
});

describe("LineSplitter.bytes", () => {
	it("keeps a character split across chunks whole, and drops only the stream's own byte-order mark", () => {
		for (const chunks of chunkings(encoder.encode(`${BOM}\u00e9\n${BOM}x`))) {
			assert.deepStrictEqual(drain(LineSplitter.bytes({ limit: 64, overflow: "drop" }), chunks), ["\u00e9", `${BOM}x`]);
		}
		// A byte-order mark in text belongs to whoever decoded it.
		assert.deepStrictEqual(drain(LineSplitter.text({ limit: 64, overflow: "drop" }), [`${BOM}x`]), [`${BOM}x`]);
	});

	it("a dropped first line is still the start of the stream", () => {
		const lines = drain(LineSplitter.bytes({ limit: 4, overflow: "drop", head: 4 }), [
			encoder.encode(`${BOM}ab\n${BOM}\n`),
		]);
		assert.deepStrictEqual(lines, [{ _tag: "LineOverflow", head: "a", limit: 4 }, BOM]);
	});

	it("copies what it holds, so a chunk's memory may be reused", () => {
		const splitter = LineSplitter.bytes({ limit: 64, overflow: "drop" });
		const chunk = encoder.encode("ab");
		splitter.push(chunk);
		chunk.fill(0x7a);
		splitter.push(chunk);
		chunk.fill(0x79);
		assert.deepStrictEqual(splitter.flush(), ["abzz"]);
	});

	it("reads a line that is not UTF-8 with U+FFFD, or reports it, and spoils no other line", () => {
		const stream = Uint8Array.from([0x61, 0x0a, 0x62, 0xff, 0x0a, 0xc3, 0x0a, 0x63]);
		for (const chunks of chunkings(stream)) {
			assert.deepStrictEqual(drain(LineSplitter.bytes({ limit: 64, overflow: "drop" }), chunks), [
				"a",
				`b${REPLACEMENT}`,
				REPLACEMENT,
				"c",
			]);
			assert.deepStrictEqual(
				drain(LineSplitter.bytes({ limit: 64, overflow: "drop", invalidUtf8: "report" }), chunks),
				["a", { _tag: "LineNotUtf8" }, { _tag: "LineNotUtf8" }, "c"],
			);
		}
	});
});
