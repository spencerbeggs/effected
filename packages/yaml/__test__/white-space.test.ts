// YAML 1.2.2 §5.5: white space is the space and the tab, and nothing else. A
// plain value loses those two at its ends and keeps every other character,
// and the writer quotes any string that would not read back as itself.
//
// What each case expects is stated from the specification, not taken from this
// package's output. The sweeps over every code unit are in
// `white-space.property.test.ts`.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlLint from "../src/YamlLint.js";

const BOM = String.fromCodePoint(0xfeff);
const NBSP = String.fromCodePoint(0xa0);
const LS = String.fromCodePoint(0x2028);
/** The characters a JavaScript `trim` takes for white space and YAML does not. */
const FOREIGN = [
	0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029,
	0x202f, 0x205f, 0x3000, 0xfeff,
].map((code) => String.fromCodePoint(code));

const read = (text: string): unknown => Result.getOrThrow(Yaml.parseResult(text));

describe("reading: only the space and the tab are white space", () => {
	it("a plain value loses those two at its ends and keeps every other", () => {
		for (const c of FOREIGN) {
			assert.deepStrictEqual(read(`- \t${c}q \t\n- q${c} \n-  ${c}q${c}\n`), [`${c}q`, `q${c}`, `${c}q${c}`]);
		}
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

	it("a dash or a question mark in front of such a character starts a plain value", () => {
		for (const c of FOREIGN) {
			for (const text of [`-${c}x`, `?${c}x`, `-${c}`]) {
				assert.deepStrictEqual(read(`${text}: ${text}\ni:\n  - ${text}\n  - [${text}]\n`), {
					[text]: text,
					i: [text, [text]],
				});
			}
		}
		for (const c of [" ", "\t"]) assert.isTrue(Result.isFailure(Yaml.parseResult(`a: -${c}x\n`)));
	});

	it("such a character in a directive is a part of its parameter", () => {
		const document = Result.getOrThrow(YamlDocument.parseResult(`%FOO a${NBSP}b c${LS}\n---\n1\n`));
		assert.deepStrictEqual(
			document.directives.map((d) => d.parameters),
			[[`a${NBSP}b`, `c${LS}`]],
		);
	});

	it("a text of nothing but such a character is a document to the linter", () => {
		const config = YamlLint.Config.make({
			rules: { "document-start": { severity: "error" }, "document-end": { severity: "error" } },
		});
		const found = (text: string) => YamlLint.lint(text, YamlLint.builtins, config).map((d) => d.rule);
		assert.includeMembers(found(NBSP), ["document-start", "document-end"]);
		for (const text of ["", " \n", BOM]) assert.deepStrictEqual(found(text), []);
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
		const found = YamlLint.lint(`a:\n  b: 1\n${NBSP.repeat(3)}c: 1\n`, YamlLint.builtins, YamlLint.defaultConfig);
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
	it("each character that is a space elsewhere, at every place in a value, a key and an item", () => {
		for (const c of FOREIGN) {
			for (const text of [c, `${c}x`, `x${c}y`, `x${c}`, `-${c}x`, `?${c}x`, `-${c}`]) {
				const value = { [text]: text, items: [text], k: 1 };
				assert.deepStrictEqual(read(Result.getOrThrow(Yaml.stringifyResult(value))), value);
			}
		}
	});

	it("a string with a line break stays one string in a flow collection", () => {
		assert.strictEqual(YamlFormat.formatToString("a: ['x\n\n  y', z]\n"), 'a: ["x\\ny", z]\n');
		const flow = Yaml.StringifyOptions.make({ defaultCollectionStyle: "flow", forceDefaultStyles: true });
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult({ a: ["x\ny"] }, flow)), '{a: ["x\\ny"]}\n');
	});

	it("a leading byte order mark is quoted, and a no-break space needs no quotes", () => {
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult(`${BOM}x`)), `'${BOM}x'\n`);
		assert.strictEqual(Result.getOrThrow(Yaml.stringifyResult({ v: `${NBSP}x${NBSP}` })), `v: ${NBSP}x${NBSP}\n`);
	});
});
