// @module-tag hostile
// How ShellScript.allCommands grows on hostile nesting, fan-out and overlap. `ShellScript.test.ts` holds what the
// walk returns; this file holds that its cost stays linear in the input for a fixed cap.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import type * as ShellScript from "../src/ShellScript.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const walk = (input: string, maxDepth?: number): ShellScript.CommandWalk =>
	ShellSyntax.parse(input).allCommands(maxDepth === undefined ? undefined : { maxDepth });

const chain = (depth: number, inner = "git commit"): string => `echo ${"$(".repeat(depth)}${inner}${")".repeat(depth)}`;

/**
 * The growth ratio of a parse and walk from `build(start)` to `build(4 * start)`: linear is near 4, quadratic near
 * 16. `Growth.measure` times each size as the fastest of five CPU-time samples and repeats a run shorter than 5 ms,
 * so the small side measures real work and not timer noise.
 */
/**
 * The kit's bound for linear work: under 10, where a quadratic scan reads 16. It was 8 here, and the deep chain read
 * 5.7x on a Linux runner where it reads 4.5x on macOS, which left a linear walk a quarter of its bound from failing.
 */
const LINEAR = 10;

const growth = (build: (size: number) => string, start: number, maxDepth?: number): number =>
	Growth.measure(
		(size) => {
			const input = build(size);
			return () => walk(input, maxDepth);
		},
		{ from: start, bound: LINEAR },
	).ratio;

describe("ShellScript.allCommands on hostile input", () => {
	it("stays linear in the input over a deep $( chain at the default cap", () => {
		const ratio = growth((size) => chain(Math.floor(size / 2)), 16_384);
		assert.isBelow(ratio, LINEAR);
	});

	it("stays linear in the input over a deep chain at a large cap", () => {
		const ratio = growth((size) => chain(Math.floor(size / 2)), 4096, 64);
		assert.isBelow(ratio, LINEAR);
	});

	it("stays linear over thousands of substitutions in one command", () => {
		const ratio = growth((size) => `echo ${"$(a) ".repeat(Math.floor(size / 5))}`, 16_384);
		assert.isBelow(ratio, LINEAR);
	});

	it("stays linear over fan-out at every depth", () => {
		const ratio = growth((size) => `echo ${"$(a $(b `c` <(d)) e) ".repeat(Math.floor(size / 26))}`, 16_384);
		assert.isBelow(ratio, LINEAR);
	});

	// The name is compared with the files that stand for a descriptor, `/proc/self/fd/0` among them.
	it.each(["/proc", "/dev", "/fd", "/proc/fd", "/..", "/."])(
		"stays linear in a shell's script file name: %s",
		(part) => {
			const { ratio } = Growth.measure(
				(size) => {
					const script = ShellSyntax.parse(`bash ${part.repeat(Math.floor(size / part.length))}`);
					return () => script.allCommands({ shellInput: true });
				},
				{ from: 16_384, bound: LINEAR },
			);
			assert.isBelow(ratio, LINEAR);
		},
	);

	// `{name}<` is looked for at the start of every word that opens with a brace.
	it.each(["{a[", "{a[ ", '{a[" ', '{a["$', "{a[\\", "{fd}<x ", "{a[0]}<x ", "{a[$x]}<x ", "{a['$x']}<x ", "{a\\\n"])(
		"stays linear over words that may name a descriptor: %j",
		(part) => {
			const ratio = growth((size) => part.repeat(Math.floor(size / part.length)), 16_384);
			assert.isBelow(ratio, LINEAR);
		},
	);

	it("stays linear in one word that may name a descriptor", () => {
		for (const part of ["$", "`", "[", "]", "'$'", "\\$"]) {
			const ratio = growth((size) => `{a[${part.repeat(Math.floor(size / part.length))}]}<x git`, 16_384);
			assert.isBelow(ratio, LINEAR, part);
		}
	});

	it("stays linear over shells that read their input, each with many redirections", () => {
		const { ratio } = Growth.measure(
			(size) => {
				const line = `bash ${"<<< 'eval sh' ".repeat(16)}\n`;
				const script = ShellSyntax.parse(line.repeat(Math.floor(size / line.length)));
				return () => script.allCommands({ shellInput: true });
			},
			{ from: 16_384, bound: LINEAR },
		);
		assert.isBelow(ratio, LINEAR);
	});
});
