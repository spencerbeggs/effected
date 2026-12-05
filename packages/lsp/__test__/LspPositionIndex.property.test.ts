// @module-tag property
import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import type { LspPositionEncoding } from "../src/index.js";
import { LspPositionIndex } from "../src/index.js";
import { offsetOf, positionOf } from "./helpers/applyEdit.js";

/** Line endings of all three kinds, pairs, lone halves and one- to three-byte characters, sized to cross checkpoints. */
const TOKENS = ["a", "é", "€", "\n", "\r", "\r\n", "\uFEFF", "\u{1F600}", "\uD83D", "\uDE00", "abcdefghij"] as const;
const text = Arbitrary.array(Arbitrary.schema(Schema.Literals(TOKENS)), { maxLength: 40 }).pipe(
	Arbitrary.map((parts) => parts.join("")),
);
const ENCODINGS: ReadonlyArray<LspPositionEncoding> = ["utf-8", "utf-16", "utf-32"];
const runs = Depth.pick({ sample: 500, full: 10_000 });
const timeout = Depth.pick({ sample: 30_000, full: 300_000 });

describe("LspPositionIndex properties", () => {
	it.prop(
		"at every code-point boundary outside a CRLF, positionAt agrees with the oracle and offsetAt inverts it",
		[text],
		([sample]) => {
			for (const encoding of ENCODINGS) {
				const index = LspPositionIndex.make(sample, encoding);
				let at = 0;
				const offsets: Array<number> = [];
				for (const point of sample) {
					offsets.push(at);
					at += point.length;
				}
				offsets.push(sample.length);
				for (const offset of offsets) {
					if (sample.charCodeAt(offset - 1) === 0x0d && sample.charCodeAt(offset) === 0x0a) continue;
					const position = index.positionAt(offset);
					assert.deepStrictEqual(position, positionOf(sample, offset, encoding));
					assert.strictEqual(index.offsetAt(position), offset);
					assert.strictEqual(offsetOf(sample, position, encoding), offset);
				}
			}
		},
		{ arbitrary: { runs }, timeout },
	);

	it.prop(
		"every offset, and every position near the text, answers a boundary the oracle can read",
		[text, Arbitrary.schema(Schema.Int)],
		([sample, seed]) => {
			for (const encoding of ENCODINGS) {
				const index = LspPositionIndex.make(sample, encoding);
				for (let offset = -1; offset <= sample.length + 1; offset++) {
					const position = index.positionAt(offset);
					// The oracle throws on a position inside a CRLF or a code point, or past a line.
					offsetOf(sample, position, encoding);
				}
				const line = Math.abs(seed % (index.lineCount + 2)) - 1;
				for (let character = -1; character < 30; character++) {
					const offset = index.offsetAt({ line, character });
					assert.isAtLeast(offset, 0);
					assert.isAtMost(offset, sample.length);
					assert.isFalse(
						sample.charCodeAt(offset - 1) >= 0xd800 &&
							sample.charCodeAt(offset - 1) <= 0xdbff &&
							sample.charCodeAt(offset) >= 0xdc00 &&
							sample.charCodeAt(offset) <= 0xdfff,
						"splits a pair",
					);
					assert.isFalse(sample.charCodeAt(offset - 1) === 0x0d && sample.charCodeAt(offset) === 0x0a, "splits a CRLF");
				}
			}
		},
		{ arbitrary: { runs }, timeout },
	);
});
