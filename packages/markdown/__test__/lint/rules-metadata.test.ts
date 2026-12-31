// The rule metadata gate and the root-purity gate. Every ported rule carries
// markdownlint's own names, description, tags and documentation link, sits in
// markdownlint's order, and every built-in rule is either ported or listed as
// uncovered; `LintRules` exports exactly the rules its `all` lists. No lint
// module but `LintRules` reaches a rule, and none but `MarkdownlintConfigFile`
// reaches the config reader, `node:` or a format engine. No module outside the
// lint imports a lint module, public or internal.

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as LintRules from "../../src/LintRules.js";
import { oracleRules } from "./helpers/markdownlint-oracle.js";

const oracle = oracleRules();
const oracleByName = new Map(oracle.map((rule) => [rule.names[0], rule]));
const oracleOrder = oracle.map((rule) => rule.names[0] as string);

describe("the rule metadata gate", () => {
	it("reads markdownlint's 53 built-in rules", () => {
		assert.lengthOf(oracle, 53);
	});

	it("gives every ported rule markdownlint's names, description, tags and link", () => {
		for (const rule of LintRules.all) {
			const reference = oracleByName.get(rule.name);
			assert.isDefined(reference, rule.name);
			assert.deepStrictEqual([...rule.names], reference?.names, rule.name);
			assert.strictEqual(rule.description, reference?.description, rule.name);
			assert.deepStrictEqual([...rule.tags], reference?.tags, rule.name);
			assert.strictEqual(rule.information, reference?.information.href, rule.name);
		}
	});

	it("accounts for every built-in rule exactly once, ported or uncovered", () => {
		const accounted = [...LintRules.all.map((rule) => rule.name), ...LintRules.uncovered];
		assert.deepStrictEqual([...accounted].sort(), [...oracleOrder].sort());
		assert.strictEqual(new Set(accounted).size, accounted.length);
	});

	it("keeps rules and uncovered in markdownlint's order", () => {
		const positions = (names: ReadonlyArray<string>) => names.map((name) => oracleOrder.indexOf(name));
		for (const list of [LintRules.all.map((rule) => rule.name), LintRules.uncovered]) {
			const at = positions(list);
			assert.deepStrictEqual(
				at,
				[...at].sort((a, b) => a - b),
			);
		}
	});

	it("exports from LintRules by name exactly the rules its array lists", () => {
		const { all, uncovered: _uncovered, ...named } = LintRules;
		const exported = new Set<unknown>(Object.values(named));
		const listed = new Set<unknown>(all);
		assert.strictEqual(exported.size, Object.values(named).length);
		for (const value of exported) assert.isTrue(listed.has(value));
		for (const rule of listed) assert.isTrue(exported.has(rule));
	});
});

const srcDir = resolve(import.meta.dirname, "..", "..", "src");

// After one of these, a `/` opens a regular expression literal rather than dividing.
const REGEX_PRECEDES = "(,=:[!&|?{};+-*%<>~^";

// Comments removed, so a TSDoc example's `import … from "…"` is not an edge.
// String-aware: a `"**/*.md"` or `"//x"` string opens no comment. A `/` after
// an operator or an opening bracket starts a regular expression literal, kept
// whole, so `/["']/` opens no string; a regex after a keyword (`return /x/`) is
// read as division, which src/ never writes.
const stripComments = (text: string): string => {
	let out = "";
	let prev = "";
	let at = 0;
	while (at < text.length) {
		const char = text[at] as string;
		const next = text[at + 1];
		if (char === "/" && next === "/") {
			const end = text.indexOf("\n", at);
			at = end === -1 ? text.length : end;
			continue;
		}
		if (char === "/" && next === "*") {
			const end = text.indexOf("*/", at + 2);
			at = end === -1 ? text.length : end + 2;
			out += " ";
			continue;
		}
		let end = -1;
		if (char === '"' || char === "'" || char === "`") {
			end = at + 1;
			while (end < text.length && text[end] !== char) end += text[end] === "\\" ? 2 : 1;
		} else if (char === "/" && (prev === "" || REGEX_PRECEDES.includes(prev))) {
			let inClass = false;
			end = at + 1;
			while (end < text.length && text[end] !== "\n") {
				const inner = text[end];
				if (inner === "\\") end++;
				else if (inner === "[") inClass = true;
				else if (inner === "]") inClass = false;
				else if (inner === "/" && !inClass) break;
				end++;
			}
		}
		if (end !== -1) {
			out += text.slice(at, end + 1);
			prev = char;
			at = end + 1;
			continue;
		}
		out += char;
		if (!/\s/.test(char)) prev = char;
		at++;
	}
	return out;
};

// Every specifier a module names: static imports and re-exports (type-only
// ones too, the stricter reading), side-effect imports and dynamic imports.
const specifiersOf = (text: string): Array<string> => {
	const source = stripComments(text);
	const found: Array<string> = [];
	for (const match of source.matchAll(/(?:^|[\s;])(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']/g))
		found.push(match[1] as string);
	for (const match of source.matchAll(/(?:^|[\s;])import\s*["']([^"']+)["']/g)) found.push(match[1] as string);
	for (const match of source.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) found.push(match[1] as string);
	return found;
};

/** Walk the import graph from `entries`: every module reached, and every bare specifier named. */
const walk = (
	entries: ReadonlyArray<string>,
): { readonly modules: ReadonlySet<string>; readonly bare: ReadonlySet<string> } => {
	const modules = new Set<string>();
	const bare = new Set<string>();
	const pending = entries.map((entry) => resolve(srcDir, entry));
	while (pending.length > 0) {
		const file = pending.pop() as string;
		if (modules.has(file)) continue;
		modules.add(file);
		for (const specifier of specifiersOf(readFileSync(file, "utf8"))) {
			if (specifier.startsWith(".")) pending.push(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));
			else bare.add(specifier);
		}
	}
	return { modules, bare };
};

const under = (modules: ReadonlySet<string>, dir: string) =>
	[...modules].map((file) => relative(srcDir, file)).filter((file) => file.startsWith(`${dir}/`));

const assertNoEngine = (bare: ReadonlySet<string>): void => {
	for (const specifier of bare) {
		assert.isFalse(specifier.startsWith("node:"), specifier);
		assert.notInclude(["@effected/jsonc", "@effected/yaml"], specifier.replace(/^(@[^/]+\/[^/]+).*$/, "$1"));
	}
};

/** Every lint module but `LintRules`, which is the rules, and `MarkdownlintConfigFile`, which reads the disk. */
const LINT_MODULES = [
	"InlineDirectives.ts",
	"LintConfig.ts",
	"LintContext.ts",
	"LintDiagnostic.ts",
	"LintRule.ts",
	"MarkdownLint.ts",
	"MarkdownlintAdapter.ts",
	"PositionMapping.ts",
];

/** Every public module of the lint. Beside these, the lint is `internal/lint/` and `internal/rules/`. */
const PUBLIC_LINT = [...LINT_MODULES, "LintRules.ts", "MarkdownlintConfigFile.ts"];

/** A file of the lint, by its path under `src/`. */
const isLint = (file: string): boolean => /^internal\/(?:lint|rules)\//.test(file) || PUBLIC_LINT.includes(file);

describe("the lint modules stay pure", () => {
	const root = walk(LINT_MODULES);

	it("reach no rule or config module", () => {
		assert.deepStrictEqual(under(root.modules, "internal/rules"), []);
		assert.notInclude([...root.modules], join(srcDir, "MarkdownlintConfigFile.ts"));
		// The control: `LintRules` does reach the rules, so the directory named above is theirs.
		assert.lengthOf(under(walk(["LintRules.ts"]).modules, "internal/rules"), 53);
	});

	it("are reached by the index with no config module and no format engine either", () => {
		const index = walk(["index.ts"]);
		for (const module of LINT_MODULES) assert.include([...index.modules], join(srcDir, module));
		assert.notInclude([...index.modules], join(srcDir, "MarkdownlintConfigFile.ts"));
		assertNoEngine(index.bare);
	});

	it("name no node: built-in and no format engine", () => {
		assertNoEngine(root.bare);
	});

	it("name the package itself nowhere, type-only or not", () => {
		// The walk follows relative edges only, so a self-name edge (`import … from
		// "@effected/markdown/LintRules"`) would reach a rule unwalked.
		for (const specifier of root.bare) assert.isFalse(specifier.startsWith("@effected/markdown"), specifier);
	});

	it("walk the real graph: they reach the host and the document", () => {
		assert.include([...root.modules], join(srcDir, "internal", "lint", "host.ts"));
		assert.include([...root.modules], join(srcDir, "MarkdownDocument.ts"));
	});
});

/** Every module of `src/` outside the lint, `index.ts` aside: it lists both sides. */
const PARSER_SIDE = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
	.filter((file) => file.endsWith(".ts") && file !== "index.ts")
	.filter((file) => !isLint(file));

/** The lint files that `text`, a module at `file`, imports, type-only or not, and the index, which lists them. */
const lintEdgesOf = (file: string, text: string): ReadonlyArray<string> =>
	specifiersOf(text)
		.filter((specifier) => specifier.startsWith(".") || /^@effected\/markdown(?:\/|$)/.test(specifier))
		.map((specifier) =>
			specifier.startsWith(".")
				? relative(srcDir, resolve(srcDir, dirname(file), specifier))
				: specifier.replace(/^@effected\/markdown\/?/, "") || "index",
		)
		.map((target) => `${target.replace(/\.js$/, "")}.ts`)
		.filter((target) => isLint(target) || target === "index.ts");

describe("the parser's side", () => {
	it("imports no lint module, public or internal", () => {
		assert.includeMembers(PARSER_SIDE, ["Markdown.ts", "MarkdownStringify.ts", "internal/blockParser.ts"]);
		for (const file of PARSER_SIDE) {
			assert.deepStrictEqual(lintEdgesOf(file, readFileSync(join(srcDir, file), "utf8")), [], file);
		}
	});

	it("knows every public lint module by a file that exists", () => {
		assert.includeMembers(readdirSync(srcDir), PUBLIC_LINT);
	});

	it("control: an edge into the lint is found from any depth and by either spelling, and no other edge is", () => {
		const cases: ReadonlyArray<readonly [file: string, specifier: string, found: ReadonlyArray<string>]> = [
			["Markdown.ts", "./internal/lint/host.js", ["internal/lint/host.ts"]],
			["internal/blocks/code.ts", "../rules/MD001.js", ["internal/rules/MD001.ts"]],
			["Markdown.ts", "@effected/markdown/internal/lint/host", ["internal/lint/host.ts"]],
			["Markdown.ts", "./LintRules.js", ["LintRules.ts"]],
			["internal/blocks/code.ts", "../../MarkdownLint.js", ["MarkdownLint.ts"]],
			["MarkdownDocument.ts", "@effected/markdown/LintRules", ["LintRules.ts"]],
			["Markdown.ts", "./index.js", ["index.ts"]],
			["Markdown.ts", "@effected/markdown", ["index.ts"]],
			["Markdown.ts", "./internal/lines.js", []],
			["Markdown.ts", "./MarkdownNode.js", []],
			["Markdown.ts", "@effected/source/LineIndex", []],
		];
		for (const [file, specifier, found] of cases) {
			assert.deepStrictEqual(lintEdgesOf(file, `import type { X } from "${specifier}";`), found, specifier);
		}
	});
});

describe("the import walker's specifier reader", () => {
	it("finds every edge shape src/ writes", () => {
		const text = [
			'export * from "./star.js";',
			'export { x } from "./named.js";',
			'export type { T } from "./type-export.js";',
			'import type { U } from "./type-import.js";',
			"import {",
			"\ta,",
			"\tb,",
			'} from "./multi-line.js";',
			'import "./side-effect.js";',
			'const lazy = await import("./dynamic.js");',
		].join("\n");
		assert.deepStrictEqual([...specifiersOf(text)].sort(), [
			"./dynamic.js",
			"./multi-line.js",
			"./named.js",
			"./side-effect.js",
			"./star.js",
			"./type-export.js",
			"./type-import.js",
		]);
	});

	it("finds no specifier inside a comment", () => {
		const text = [
			'// import { z } from "./line-comment.js";',
			'/* export * from "./block-comment.js"; */',
			"/**",
			' * import { w } from "../../src/LintRules.js";',
			" */",
			'import { kept } from "./kept.js";',
		].join("\n");
		assert.deepStrictEqual(specifiersOf(text), ["./kept.js"]);
	});

	it("opens no comment inside a string or a regular expression", () => {
		const text = [
			'const glob = "**/*.md";',
			'import { afterGlob } from "./after-glob.js";',
			"const url = 'https://example.com/x';",
			'import { afterUrl } from "./after-url.js";',
			"const quote = /[\"']/g;",
			'import { afterRegex } from "./after-regex.js";',
			"const ratio = width / 2 / 3;",
			'import { afterDivision } from "./after-division.js";',
		].join("\n");
		assert.deepStrictEqual(specifiersOf(text), [
			"./after-glob.js",
			"./after-url.js",
			"./after-regex.js",
			"./after-division.js",
		]);
	});
});
