// YAML 1.2.2 §5.5: white space is the space and the tab, and nothing else. A
// plain value loses those two at its ends and keeps every other character,
// and the writer quotes any string that would not read back as itself.
//
// The sweeps cover every UTF-16 code unit. What each one expects is stated
// here from the specification, not taken from this package's output.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { Yaml, YamlFormat, YamlLint, YamlLintConfig, YamlStringifyOptions } from "../src/index.js";

const LF = 0x0a;
const CR = 0x0d;
const BOM = String.fromCodePoint(0xfeff);
const NBSP = String.fromCodePoint(0xa0);
const LS = String.fromCodePoint(0x2028);

/** The 29 control characters YAML 1.2.2 §5.1 does not allow raw in a document. */
const isRefused = (code: number): boolean => code < 0x20 && code !== 0x09 && code !== LF && code !== CR;
const isLineBreak = (code: number): boolean => code === LF || code === CR;
/** ASCII punctuation is syntax at the start of a plain value, and has its own tests. */
const isPunctuation = (code: number): boolean =>
	code > 0x20 && code < 0x7f && !/[A-Za-z0-9]/.test(String.fromCharCode(code));

const strip = (text: string): string => text.replace(/^[ \t]+|[ \t]+$/g, "");
const hex = (code: number): string => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;

/** The code units for which `wrong` answers true, over all 65,536. */
const sweep = (wrong: (character: string, code: number) => boolean): ReadonlyArray<string> => {
	const failed: Array<string> = [];
	for (let code = 0; code <= 0xffff; code++) {
		if (wrong(String.fromCharCode(code), code)) failed.push(hex(code));
	}
	return failed;
};

const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

/** Whether `parse(stringify(value))` is `value`, for a value of strings, arrays and plain objects. */
const survives = (value: unknown, options?: YamlStringifyOptions): boolean => {
	const written = Yaml.stringifyResult(value, options);
	if (Result.isFailure(written)) return false;
	const reread = Yaml.parseResult(written.success);
	return Result.isSuccess(reread) && JSON.stringify(reread.success) === JSON.stringify(value);
};

describe("reading: only the space and the tab are white space", () => {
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

	it("a mapping value, a key, a list item and a flow item keep them too", () => {
		for (const c of [NBSP, LS, BOM, String.fromCodePoint(0x3000), String.fromCodePoint(0x85)]) {
			const text = `${c}x${c}`;
			assert.deepStrictEqual(read(`v: ${text}\n`), { v: text });
			assert.deepStrictEqual(read(`a:\n  ${text}: 1\n`), { a: { [text]: 1 } });
			assert.deepStrictEqual(read(`- ${text}\n- ${text}: 1\n`), [text, { [text]: 1 }]);
			assert.deepStrictEqual(read(`[${text}, { ${text}: ${text} }]\n`), [text, { [text]: text }]);
			assert.deepStrictEqual(read(`? ${text}\n: ${text}\n`), { [text]: text });
		}
	});

	it("a value of one such character alone is that character, not null", () => {
		for (const c of [NBSP, LS, BOM]) {
			assert.deepStrictEqual(read(`v: ${c}\nw:\n  - ${c}\n`), { v: c, w: [c] });
		}
	});

	it("a value beside such a character is no number, boolean or null", () => {
		assert.deepStrictEqual(read(`a: ${NBSP}1\nb: true${NBSP}\nc: ${LS}null\n`), {
			a: `${NBSP}1`,
			b: `true${NBSP}`,
			c: `${LS}null`,
		});
	});

	it("a value over several lines keeps them at the ends of each line, plain and quoted", () => {
		const folded = `x ${NBSP}y${NBSP} ${LS} z`;
		const lines = `x\n  ${NBSP}y${NBSP} \n  ${LS}\n  z`;
		assert.deepStrictEqual(read(`a: ${lines}\n`), { a: folded });
		assert.deepStrictEqual(read(`a: "${lines}"\n`), { a: folded });
		assert.deepStrictEqual(read(`a: '${lines}'\n`), { a: folded });
		assert.deepStrictEqual(read(`a:\n  - ${lines.replaceAll("\n", "\n  ")}\n`), { a: [folded] });
	});

	it("a line holding only such a character is no blank line above a comment", () => {
		const source = `a: |-\n  x\n  ${NBSP}\n# c\nb: 1\n`;
		assert.strictEqual(YamlFormat.formatToString(source), source);
	});

	it("such a character at the start of a line is no indentation to the linter", () => {
		const found = YamlLint.run(`a:\n  b: 1\n${NBSP.repeat(3)}c: 1\n`, YamlLint.builtins, YamlLintConfig.default);
		assert.deepStrictEqual(
			found.filter((d) => d.rule === "indentation").map((d) => d.message),
			[],
		);
	});
});

describe("a byte order mark is framing only where a document may start", () => {
	it("before the first content of a document, and before a marker line", () => {
		assert.deepStrictEqual(read(`${BOM}a: 1\nb: 2\n`), { a: 1, b: 2 });
		assert.deepStrictEqual(read(`# c\n${BOM}a: 1\n`), { a: 1 });
		const all = (text: string) => Result.getOrThrow(Yaml.parseAllResult(text));
		assert.deepStrictEqual(all(`${BOM}a: 1\n...\n${BOM}b: 2\n`), [{ a: 1 }, { b: 2 }]);
		assert.deepStrictEqual(all(`---\na: 1\n${BOM}---\nb: 2\n`), [{ a: 1 }, { b: 2 }]);
	});

	it("anywhere else it is a character of the value or the key", () => {
		assert.deepStrictEqual(read(`a: 1\n${BOM}b: 2\n`), { a: 1, [`${BOM}b`]: 2 });
		assert.deepStrictEqual(read(`${BOM}${BOM}a: 1\n`), { [`${BOM}a`]: 1 });
		assert.deepStrictEqual(read(`---\n${BOM}a: 1\n`), { [`${BOM}a`]: 1 });
	});
});

describe("writing: a string reads back as itself", () => {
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

	it("a string with a line break stays one string in a flow collection", () => {
		assert.strictEqual(YamlFormat.formatToString("a: ['x\n\n  y', z]\n"), 'a: ["x\\ny", z]\n');
		const flow = YamlStringifyOptions.make({ defaultCollectionStyle: "flow", forceDefaultStyles: true });
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult({ a: ["x\ny"] }, flow)), '{a: ["x\\ny"]}\n');
	});

	it("a leading byte order mark is quoted, and a no-break space needs no quotes", () => {
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult(`${BOM}x`)), `'${BOM}x'\n`);
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult({ v: `${NBSP}x${NBSP}` })), `v: ${NBSP}x${NBSP}\n`);
	});
});
