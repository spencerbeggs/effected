// @module-tag hostile
// How Fmt's scans grow on hostile input. `Fmt.test.ts` holds what they return.

import { describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Doc, Fmt, Render } from "../src/index.js";

describe("Fmt.stripAnsi on an unterminated sequence", () => {
	// A quadratic regex took minutes on a million characters; each of these is one pass.
	for (const [name, make] of [
		["an operating system command", (count: number) => `\u001b]${"a".repeat(count)}`],
		["a device control string", (count: number) => `\u001bP${"a".repeat(count)}`],
		["a control sequence of parameters", (count: number) => `\u001b[${"1;".repeat(count / 2)}`],
		["a run of two-byte escapes", (count: number) => "\u001b ".repeat(count / 2)],
	] as const) {
		it(`strips ${name} in time linear in its length`, () => {
			Growth.assertOrder(
				(count) => {
					const input = make(count);
					return () => Fmt.stripAnsi(input);
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});

describe("Fmt.suggest on a long typed value", () => {
	it("stays linear in the value against short names", () => {
		Growth.assertOrder(
			(count) => {
				const long = "x".repeat(count);
				return () => Fmt.suggest(long, ["build", "test"]);
			},
			{ from: 20_000, order: 1 },
		);
	});

	// Against names as long as the value the edit distance is bounded by the suggestion threshold, not by the
	// product of the two lengths.
	it("stays linear in the value against names as long", () => {
		Growth.assertOrder(
			(count) => {
				const long = "x".repeat(count);
				const names = [`${long}yyy`, long.slice(1)];
				return () => Fmt.suggest(long, names);
			},
			{ from: 20_000, order: 1 },
		);
	});
});

describe("Fmt.sanitize on long hostile runs", () => {
	const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
	// Each run is one a lookaround that rescans, or a per-line pass that rereads the text, would retry from every
	// character of.
	for (const [name, make] of [
		["invisible and bidi characters", (count: number) => `a${c(0x200b, 0x202e, 0xe0041).repeat(count)}b`],
		["joiners that are all strays", (count: number) => `${c(0xe9)}${c(0x200d).repeat(count)}${c(0xe9)}`],
		["a kept joiner between every pair of letters", (count: number) => `${c(0xe9)}${c(0x200d)}`.repeat(count)],
		["presentation selectors", (count: number) => `${c(0x2764)}${c(0xfe0f).repeat(count)}x`],
		["bidi marks after a right-to-left letter", (count: number) => `${c(0x5d0)}${c(0x200f, 0x200e).repeat(count)}b`],
		[
			"a bidi mark on every one of many lines",
			(count: number) => `${c(0x5d0)}${c(0x200f)}\na${c(0x200f)}\n`.repeat(count),
		],
		["lone surrogates", (count: number) => String.fromCharCode(0xd83d).repeat(count)],
		["line separators and fillers", (count: number) => `a${c(0x2028, 0x3164, 0x85).repeat(count)}b`],
		["escapes between invisible characters", (count: number) => `${c(0x1b)}[31m${c(0x200b)}`.repeat(count)],
		["plain text, which takes no pass", (count: number) => "plain text\n".repeat(count)],
	] as const) {
		// A marker is up to ten characters for one, so revealed output is several times its input: still one pass.
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			it(`stays linear in a run of ${name}, under ${invisible}`, () => {
				Growth.assertOrder(
					(count) => {
						// Two inputs taken in turn, so the call is never on one fixed argument.
						const inputs = [make(count), `x${make(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return Fmt.sanitize(inputs[turn & 1] as string, { invisible }).length;
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
	}
});

describe("Fmt.sanitize with escapes and spaces revealed on long hostile runs", () => {
	const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
	for (const [name, make] of [
		["complete escape sequences", (count: number) => `${c(0x1b)}[31mx`.repeat(count / 4)],
		["an unterminated operating system command", (count: number) => `${c(0x1b)}]${"a".repeat(count)}`],
		["lone escapes", (count: number) => c(0x1b).repeat(count)],
		["lone carriage returns", (count: number) => `a${c(0x0d).repeat(count)}b`],
		["carriage returns before line feeds", (count: number) => `a${c(0x0d)}\n`.repeat(count / 3)],
		["space look-alikes", (count: number) => `a${c(0xa0, 0x3000).repeat(count / 2)}b`],
		["plain text with CR LF line ends, which takes no pass", (count: number) => "plain text\r\n".repeat(count / 12)],
	] as const) {
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			it(`stays linear in a run of ${name}, under ${invisible}`, () => {
				Growth.assertOrder(
					(count) => {
						const inputs = [make(count), `x${make(count)}`];
						let turn = 0;
						return () => {
							turn += 1;
							return Fmt.sanitize(inputs[turn & 1] as string, { invisible, escapes: "reveal", spaces: "reveal" })
								.length;
						};
					},
					{ from: 20_000, order: 1 },
				);
			});
		}
		it(`stays linear in a run of ${name}, by default`, () => {
			Growth.assertOrder(
				(count) => {
					const inputs = [make(count), `x${make(count)}`];
					let turn = 0;
					return () => {
						turn += 1;
						return Fmt.sanitize(inputs[turn & 1] as string).length;
					};
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});

describe("a document of revealed characters", () => {
	const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
	const ctx = Render.contextOf({ audience: "human", color: "basic", width: 80 });
	for (const [name, build] of [
		[
			"a diff of many lines, each with hidden characters",
			(count: number) => Doc.diffText(`+a${c(0x200b, 0x202e)}b\n`.repeat(count / 4)),
		],
		["one diff line that is all hidden characters", (count: number) => Doc.diffText(`+${c(0x202e).repeat(count)}`)],
		[
			"a paragraph that wraps between markers",
			(count: number) => Doc.paragraph(Doc.invisible("reveal", `ab ${c(0x200b)} `.repeat(count / 4))),
		],
	] as const) {
		it(`renders ${name} in time linear in its length`, () => {
			Growth.assertOrder(
				(count) => {
					const document = [build(count)];
					return () => Render.ansi(document, ctx).length;
				},
				{ from: 20_000, order: 1 },
			);
		});
	}
});
