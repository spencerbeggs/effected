// @module-tag hostile
// How the forms of UntrustedText grow on long hostile runs. `UntrustedText.test.ts` holds what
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
	["a run of spaces the cut lands in", (count) => `a${" ".repeat(count)}b`],
	["a run of white space that is not a space", (count) => `a${c(0xa0, 0x2003, 0x3000).repeat(count)}b`],
	["a run of bidi marks after a right-to-left letter", (count) => `${c(0x5d0)}${c(0x200f, 0x200e).repeat(count)}b`],
	["a bidi mark on every one of many lines", (count) => `${c(0x5d0)}${c(0x200f)}\na${c(0x200f)}\n`.repeat(count)],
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

describe("UntrustedText.line with preserved white space on long hostile runs", () => {
	for (const [name, shape] of SHAPES) {
		for (const limit of [100, Number.POSITIVE_INFINITY]) {
			it(`stays linear in ${name}, limit ${limit}`, () => {
				Growth.assertOrder(
					(count) => {
						const inputs = [shape(count), `x${shape(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return UntrustedText.line(inputs[turn & 1] as string, { limit, whitespace: "preserve" }).length;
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

describe("UntrustedText.block on long hostile runs", () => {
	for (const [name, shape] of SHAPES) {
		it(`stays linear in ${name}`, () => {
			Growth.assertOrder(
				(count) => {
					const inputs = [shape(count), `x${shape(count)}`];
					let turn = 0;
					return () => {
						turn += 1;
						return UntrustedText.block(inputs[turn & 1] as string).length;
					};
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});

// A marker is up to ten characters for one, so revealed output is several times its input, and the pieces of
// `revealed` are as many as the markers: each is still one pass over the text.
describe("UntrustedText with invisible: reveal and keep on long hostile runs", () => {
	const forms: ReadonlyArray<readonly [string, (text: string) => number]> = [
		["block, revealed", (text) => UntrustedText.block(text, { invisible: "reveal" }).length],
		["block, kept", (text) => UntrustedText.block(text, { invisible: "keep" }).length],
		["revealed", (text) => UntrustedText.revealed(text).length],
		["line, revealed, limit 100", (text) => UntrustedText.line(text, { invisible: "reveal", limit: 100 }).length],
		[
			"line, revealed, no limit",
			(text) => UntrustedText.line(text, { invisible: "reveal", limit: Number.POSITIVE_INFINITY }).length,
		],
	];
	for (const [name, shape] of SHAPES) {
		for (const [form, run] of forms) {
			it(`${form} stays linear in ${name}`, () => {
				Growth.assertOrder(
					(count) => {
						const inputs = [shape(count), `x${shape(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return run(inputs[turn & 1] as string);
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
	}
});

describe("UntrustedText with escapes and spaces revealed on long hostile runs", () => {
	const all = { escapes: "reveal", spaces: "reveal" } as const;
	const EXTRA: ReadonlyArray<readonly [string, (count: number) => string]> = [
		["lone carriage returns", (count) => `a${String.fromCodePoint(0x0d).repeat(count)}b`],
		["carriage returns before line feeds", (count) => `a${String.fromCodePoint(0x0d)}\n`.repeat(count / 3)],
		["escapes", (count) => `${String.fromCodePoint(0x1b)}[31m`.repeat(count / 5)],
		["space look-alikes", (count) => `a${String.fromCodePoint(0xa0, 0x3000).repeat(count / 2)}b`],
	];
	const forms: ReadonlyArray<readonly [string, (text: string) => number]> = [
		["block by default", (text) => UntrustedText.block(text).length],
		["block, removing", (text) => UntrustedText.block(text, all).length],
		["block, revealing", (text) => UntrustedText.block(text, { ...all, invisible: "reveal" }).length],
		["block, keeping", (text) => UntrustedText.block(text, { ...all, invisible: "keep" }).length],
		["revealed, removing", (text) => UntrustedText.revealed(text, { ...all, invisible: "remove" }).length],
		["revealed, keeping", (text) => UntrustedText.revealed(text, { ...all, invisible: "keep" }).length],
		["line", (text) => UntrustedText.line(text, { ...all, limit: Number.POSITIVE_INFINITY }).length],
	];
	for (const [name, shape] of [...SHAPES, ...EXTRA]) {
		for (const [form, run] of forms) {
			it(`${form} stays linear in ${name}`, () => {
				Growth.assertOrder(
					(count) => {
						const inputs = [shape(count), `x${shape(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return run(inputs[turn & 1] as string);
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
	}
});

// An entry per hazard, with its offset in the original text: the passes move every kept character once each.
describe("UntrustedText.hazards, marked and cutAt on long hostile runs", () => {
	const forms: ReadonlyArray<readonly [string, (text: string) => number]> = [
		["hazards", (text) => UntrustedText.hazards(text).length],
		["marked", (text) => UntrustedText.marked(text).length],
		["cutAt", (text) => UntrustedText.cutAt(text, text.length - 1)],
	];
	const EXTRA: ReadonlyArray<readonly [string, (count: number) => string]> = [
		["a hazard between every pair of letters", (count) => `a${c(0x200b)}`.repeat(count)],
		["a run of marker openings", (count) => "<U+".repeat(count)],
	];
	for (const [name, shape] of [...SHAPES, ...EXTRA]) {
		for (const [form, run] of forms) {
			it(`${form} stays linear in ${name}`, () => {
				Growth.assertOrder(
					(count) => {
						const inputs = [shape(count), `x${shape(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return run(inputs[turn & 1] as string);
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
	}
});
