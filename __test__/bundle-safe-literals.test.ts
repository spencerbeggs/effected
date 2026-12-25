import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind, computeLineStarts } from "typescript/ast";
import { assert, describe, it } from "vitest";
import type { Token } from "./support/tokenize.js";
import { tokenize } from "./support/tokenize.js";
import { workingFiles } from "./support/tracked-files.js";

/**
 * No kit source spells a control character where a bundler may print it into a bundle as a raw byte.
 *
 * @remarks
 * A consumer bundles the kit into a committed GitHub Action. rolldown's printer writes most C0 controls and DEL in a
 * string literal raw, in every release the kit has used, and from 1.5.0 its minifier writes every control in a
 * template raw, `\0` included. A raw NUL makes git treat the bundle as binary, and a text lint refuses any of them.
 * So a control character the source needs is built at run time (`String.fromCodePoint(0)`), and a sentinel that
 * needs none takes a private-use code point instead.
 *
 * `effected action build` escapes every control character in a bundle's literals, whatever the source spelled, so a
 * bundle it writes does not depend on this rule. The rule stays for every other bundler, and for an `effected` that
 * predates the escaping. It lowers the odds and guarantees nothing: rolldown 1.6.0's minifier folds the run-time
 * spelling into a raw byte too.
 *
 * Three rules, each the shape a probe of rolldown 1.5.0 showed printing raw:
 *
 * - an untagged template's text holds no control character but tab, newline and CR;
 * - a string literal holds none of the controls the printer writes raw: everything but NUL, BEL, BS, tab, newline,
 *   VT, FF, CR and ESC, which it escapes;
 * - a `const` is not bound to a string literal holding any control character, since a minifier inlines such a
 *   constant into the templates that use it.
 *
 * A tagged template (`String.raw`) is printed from its raw text, so it is exempt, and so is a regular expression
 * literal, which the printer writes as written.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The controls rolldown's printer escapes in a string literal: NUL, BEL, BS, tab, LF, VT, FF, CR and ESC. */
const ESCAPED_IN_STRINGS: ReadonlySet<number> = new Set([0x00, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x1b]);

/** A C0 control or DEL. */
const isControl = (code: number): boolean => code < 0x20 || code === 0x7f;

/** Tab, LF and CR: whitespace every text tool accepts. */
const isTextWhitespace = (code: number): boolean => code === 0x09 || code === 0x0a || code === 0x0d;

const codes = (text: string): ReadonlyArray<number> => Array.from(text, (char) => char.codePointAt(0) ?? 0);

const label = (code: number): string => `U+${code.toString(16).toUpperCase().padStart(4, "0")}`;

const TEMPLATE_STARTS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.NoSubstitutionTemplateLiteral,
	SyntaxKind.TemplateHead,
]);

const TEMPLATE_PARTS: ReadonlySet<SyntaxKind> = new Set([
	...TEMPLATE_STARTS,
	SyntaxKind.TemplateMiddle,
	SyntaxKind.TemplateTail,
]);

/** Tokens that end an expression, so a template right after one is tagged by it. */
const TAG_ENDS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.Identifier,
	SyntaxKind.CloseParenToken,
	SyntaxKind.CloseBracketToken,
	SyntaxKind.GreaterThanToken,
]);

/** Each `line: what` a source holds that a bundler may print as a raw control byte. */
const unsafeLiterals = (text: string): ReadonlyArray<string> => {
	const tokens = tokenize(text);
	const lineStarts = computeLineStarts(text);
	const lineOf = (position: number): number => {
		let line = 0;
		while (line + 1 < lineStarts.length && (lineStarts[line + 1] ?? Number.POSITIVE_INFINITY) <= position) {
			line += 1;
		}
		return line + 1;
	};
	const found: Array<string> = [];
	const report = (token: Token, what: string, bad: ReadonlyArray<number>): void => {
		found.push(`${lineOf(token.start)}: ${what} holds ${[...new Set(bad)].map(label).join(", ")}`);
	};
	// Whether the template being read is tagged, set at its first part and held to its last.
	let tagged = false;
	for (let i = 0; i < tokens.length; i += 1) {
		const token = tokens[i];
		if (token === undefined) continue;
		if (TEMPLATE_PARTS.has(token.kind)) {
			if (TEMPLATE_STARTS.has(token.kind)) tagged = TAG_ENDS.has(tokens[i - 1]?.kind ?? SyntaxKind.Unknown);
			const bad = codes(token.cooked ?? "").filter((code) => isControl(code) && !isTextWhitespace(code));
			if (!tagged && bad.length > 0) report(token, "a template", bad);
			continue;
		}
		if (token.kind !== SyntaxKind.StringLiteral) continue;
		const all = codes(token.value).filter((code) => isControl(code) && !isTextWhitespace(code));
		const raw = all.filter((code) => !ESCAPED_IN_STRINGS.has(code));
		if (raw.length > 0) {
			report(token, "a string", raw);
		} else if (
			all.length > 0 &&
			tokens[i - 1]?.kind === SyntaxKind.EqualsToken &&
			tokens[i - 2]?.kind === SyntaxKind.Identifier &&
			tokens[i - 3]?.kind === SyntaxKind.ConstKeyword
		) {
			report(token, `the constant ${tokens[i - 2]?.value}`, all);
		}
	}
	return found;
};

describe("unsafeLiterals", () => {
	const c = (code: number): string => String.fromCodePoint(code);
	const escaped = (code: number): string => `\\u${code.toString(16).padStart(4, "0")}`;

	it("flags a control escape in a template, the spelling rolldown 1.5.0 printed as a raw NUL", () => {
		assert.lengthOf(unsafeLiterals(`const a = \`${escaped(0)}SLASH\${x}${escaped(0)}\`;`), 2);
		assert.lengthOf(unsafeLiterals(`const a = \`${escaped(0x1b)}[1m\`;`), 1);
		assert.lengthOf(unsafeLiterals(`f(\`\${a}\\0\${b}\`);`), 1);
	});

	it("flags a string holding a control the printer writes raw, and a control constant", () => {
		assert.lengthOf(unsafeLiterals(`if (c === "${escaped(0x7f)}") {}`), 1);
		assert.lengthOf(unsafeLiterals(`const RS = "${escaped(0x1e)}";`), 1);
		assert.lengthOf(unsafeLiterals(`const ESC = "${escaped(0x1b)}[";`), 1);
	});

	it("passes what the printer keeps as text", () => {
		assert.deepStrictEqual(unsafeLiterals(`if (c === "\\0" || c === "${escaped(0x1b)}") {}`), []);
		assert.deepStrictEqual(unsafeLiterals("const a = `a\\tb\\nc\\r`;"), []);
		assert.deepStrictEqual(unsafeLiterals(`const r = /[${escaped(0)}-${escaped(0x1f)}]/;`), []);
		assert.deepStrictEqual(unsafeLiterals(`const s = String.raw\`${escaped(0)}-${escaped(0x1f)}\`;`), []);
		assert.deepStrictEqual(
			unsafeLiterals(`const NUL = String.fromCodePoint(0);\nconst k = \`\${a}\${NUL}\${b}\`;`),
			[],
		);
		assert.deepStrictEqual(unsafeLiterals(`// a comment with ${c(0x1b)} is not a literal`), []);
	});
});

describe("kit sources", () => {
	it("spell no control character a bundler may print as a raw byte", () => {
		const files = workingFiles(ROOT, [
			":(glob)packages/*/src/**/*.ts",
			":(glob)packages/*/src/**/*.tsx",
			":(glob)packages/*/src/**/*.mts",
		]).filter((file) => !file.endsWith(".d.ts"));
		// Above what the listing holds without `:(glob)`, whose `**/` then skips every file directly under `src/`.
		assert.isAbove(files.length, 1000, "the source listing found too few files to judge");
		const offenders = files.flatMap((file) =>
			unsafeLiterals(readFileSync(join(ROOT, file), "utf8")).map((hit) => `${file}:${hit}`),
		);
		assert.deepStrictEqual(
			offenders,
			[],
			"build the character at run time (String.fromCodePoint) or use a private-use sentinel",
		);
	});
});
