// @module-tag hostile
// How UntrustedText.line and UntrustedText.verbatim grow on long hostile runs. `UntrustedText.test.ts` holds what
// they answer.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { UntrustedText } from "../src/index.js";

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

// Each shape is a run that a pattern anchored at an end, or a lookaround that rescans, would retry from every
// character of: joiners that are all strays, a joiner between every pair of letters (all kept), selectors that are
// all strays, white space that never reaches the end, invisible characters, and one grapheme the length of the text.
const SHAPES: ReadonlyArray<readonly [string, (count: number) => string]> = [
	["a run of joiners", (count) => `${c(0xe9)}${c(0x200d).repeat(count)}${c(0xe9)}`],
	["a kept joiner between every pair of letters", (count) => `${c(0xe9)}${c(0x200d)}`.repeat(count)],
	["a run of presentation selectors", (count) => `${c(0x2764)}${c(0xfe0f).repeat(count)}x`],
	["a run of white space that does not reach the end", (count) => `a${" \n\t".repeat(count)}b`],
	["a run of invisible and bidi characters", (count) => `a${c(0x200b, 0x202e, 0xe0041).repeat(count)}b`],
	["one grapheme as long as the text", (count) => `e${c(0x0301).repeat(count)}`],
	["a run of lone surrogates", (count) => String.fromCharCode(0xd83d).repeat(count)],
];

describe("UntrustedText.line on long hostile runs", () => {
	for (const [name, shape] of SHAPES) {
		for (const limit of [100, Number.POSITIVE_INFINITY]) {
			it(`stays linear in ${name}, limit ${limit}`, () => {
				Growth.assertOrder(
					(count) => {
						// Two inputs taken in turn, so the call is never on one fixed argument.
						const inputs = [shape(count), `x${shape(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return UntrustedText.line(inputs[turn & 1] as string, { limit }).length;
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
	}
});

describe("UntrustedText.verbatim on long hostile runs", () => {
	for (const [name, shape] of SHAPES) {
		it(`stays linear in ${name}`, () => {
			Growth.assertOrder(
				(count) => {
					const inputs = [shape(count), `x${shape(count)}`];
					let turn = 0;
					return () => {
						turn += 1;
						return UntrustedText.verbatim(inputs[turn & 1] as string).length;
					};
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});
