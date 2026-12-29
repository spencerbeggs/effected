// @module-tag property
// YAML 1.2.2 §5.5 over the UTF-16 code units: a plain value loses the space and
// the tab at its ends and keeps every other character, and the writer quotes
// any string that would not read back as itself. What each sweep expects is
// stated from the specification. The fixed cases are in `white-space.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import { Yaml, YamlStringifyOptions } from "../src/index.js";

const LF = 0x0a;
const CR = 0x0d;

/** The 29 control characters YAML 1.2.2 §5.1 does not allow raw in a document. */
const isRefused = (code: number): boolean => code < 0x20 && code !== 0x09 && code !== LF && code !== CR;
const isLineBreak = (code: number): boolean => code === LF || code === CR;
/** ASCII punctuation is syntax at the start of a plain value, and has its own tests. */
const isPunctuation = (code: number): boolean =>
	code > 0x20 && code < 0x7f && !/[A-Za-z0-9]/.test(String.fromCharCode(code));

const strip = (text: string): string => text.replace(/^[ \t]+|[ \t]+$/g, "");
const hex = (code: number): string => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;

/**
 * The code units a run covers: all 65,536 at full depth. A sample is the first
 * 0x180, every one near a character JavaScript calls white space or a line
 * separator, the last 0x110, and one in 101 of the rest.
 */
const UNITS: ReadonlyArray<number> = Array.from({ length: 0x10000 }, (_, code) => code).filter(
	Depth.pick({
		sample: (code: number) =>
			code < 0x180 ||
			code >= 0xfef0 ||
			(code >= 0x1ff0 && code < 0x2070) ||
			code === 0x1680 ||
			code === 0x3000 ||
			code % 101 === 0,
		full: () => true,
	}),
);

/** The code units of this run for which `wrong` answers true. */
const sweep = (wrong: (character: string, code: number) => boolean): ReadonlyArray<string> => {
	const failed: Array<string> = [];
	for (const code of UNITS) {
		if (wrong(String.fromCharCode(code), code)) failed.push(hex(code));
	}
	return failed;
};

/** Whether `parse(stringify(value))` is `value`, for a value of strings, arrays and plain objects. */
const survives = (value: unknown, options?: YamlStringifyOptions): boolean => {
	const written = Yaml.stringifyResult(value, options);
	if (Result.isFailure(written)) return false;
	const reread = Yaml.parseResult(written.success);
	return Result.isSuccess(reread) && JSON.stringify(reread.success) === JSON.stringify(value);
};

describe("reading", () => {
	/** The scalar with `c` at the start, inside, at the end and at both ends. */
	const scalars = (c: string): ReadonlyArray<string> => [`${c}q`, `q${c}q`, `q${c}`, `${c}q${c}`];
	/** Whether a list of `sources` reads as `expected`: one document for each code unit keeps the sweep short. */
	const readsAs = (sources: ReadonlyArray<string>, expected: ReadonlyArray<string>): boolean => {
		const result = Yaml.parseResult(`- ${sources.join("\n- ")}\n`);
		return Result.isSuccess(result) && JSON.stringify(result.success) === JSON.stringify(expected);
	};

	it("a plain value loses the space and the tab at its ends, and no other character anywhere", () => {
		const failed = sweep((c, code) => {
			if (isLineBreak(code) || isRefused(code)) return false;
			const [start, inside, end, both] = scalars(c) as [string, string, string, string];
			const plain = isPunctuation(code)
				? // `q:` ends in the value indicator.
					code === 0x3a
					? [inside]
					: [inside, end]
				: [start, inside, end, both];
			return !readsAs(plain, plain.map(strip));
		});
		assert.deepStrictEqual(failed, []);
	}, 60_000);

	it("a quoted string loses no character", () => {
		const failed = sweep((c, code) => {
			if (isLineBreak(code) || isRefused(code)) return false;
			const single = c === "'" ? [] : scalars(c);
			const double = c === '"' || c === "\\" ? [] : scalars(c);
			return !readsAs([...single.map((t) => `'${t}'`), ...double.map((t) => `"${t}"`)], [...single, ...double]);
		});
		assert.deepStrictEqual(failed, []);
	}, 60_000);

	it("the 29 control characters are refused everywhere", () => {
		let checked = 0;
		for (let code = 0; code < 0x20; code++) {
			if (!isRefused(code)) continue;
			checked++;
			for (const text of scalars(String.fromCharCode(code))) {
				for (const source of [text, `'${text}'`, `"${text}"`]) {
					assert.isTrue(Result.isFailure(Yaml.parseResult(source)), hex(code));
				}
			}
		}
		assert.strictEqual(checked, 29);
	});
});

describe("writing", () => {
	const strings = (c: string): ReadonlyArray<string> => [c, `${c}x`, `x${c}y`, `x${c}`, `x ${c} y`];
	const styles: ReadonlyArray<readonly [name: string, options: YamlStringifyOptions | undefined]> = [
		["in block collections", undefined],
		["in flow collections", YamlStringifyOptions.make({ defaultCollectionStyle: "flow" })],
		["folded to a narrow line", YamlStringifyOptions.make({ lineWidth: 4 })],
	];

	for (const [name, options] of styles) {
		it(`every code unit, as values, keys and list items ${name}`, () => {
			const failed = sweep((c) => {
				const all = strings(c);
				return !survives([all, Object.fromEntries(all.map((s) => [s, s])), { k: { [c]: c } }], options);
			});
			assert.deepStrictEqual(failed, []);
		}, 60_000);
	}

	it("every code unit, at the start of the whole document and of its first key", () => {
		const failed = sweep((c) => !survives(`${c}x`) || !survives({ [`${c}x`]: c }));
		assert.deepStrictEqual(failed, []);
	}, 60_000);
});
