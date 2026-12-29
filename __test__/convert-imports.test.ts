import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind } from "typescript/ast";
import { assert, describe, it } from "vitest";
import type { Table } from "../lib/scripts/convert-imports.js";
import { TYPESCRIPT_PATH, convertSource, parseTable } from "../lib/scripts/convert-imports.js";
import type { Token } from "./support/tokenize.js";
import { tokenize } from "./support/tokenize.js";

/**
 * The import codemod of a package conversion (`pnpm convert:imports`), rule by rule of step 6 of
 * okf/runbooks/convert-a-package.md. Each folder of the fixtures is one rule, `before.ts` rewritten to `after.ts`.
 */
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "fixtures/convert-imports");

const TABLE: Table = {
	package: "@effected/sample",
	special: { NodeSample: "node", SampleServer: "testing" },
	names: {
		SemVer: { module: "SemVer", member: null, inherited: ["fields"] },
		InvalidVersionError: { module: "SemVer", member: "InvalidVersionError" },
		ParseOptions: { module: "SemVer", member: "ParseOptions" },
		parse: { module: "SemVer", member: "parse" },
		InvalidRangeError: { module: "Range", member: "InvalidRangeError" },
		sealSpan: { module: "SpanSeal", member: "seal" },
		NodeSample: { module: "NodeSample", member: null },
		LayerOptions: { module: "NodeSample", member: "LayerOptions" },
		makeNodeLayer: { module: "NodeSample", member: "makeLayer" },
		SampleServer: { module: "SampleServer", member: null },
	},
};

const RULES = [
	"assignment-default",
	"inherited-static",
	"literals",
	"merged-statements",
	"namespace-and-class",
	"passed-helper",
	"shadowed",
	"special-entry",
	"type-only",
	"value-and-type",
];

const fixture = (rule: string, side: "after" | "before"): string =>
	readFileSync(join(FIXTURES, rule, `${side}.ts`), "utf8");

const LITERALS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.StringLiteral,
	SyntaxKind.NoSubstitutionTemplateLiteral,
	SyntaxKind.TemplateHead,
	SyntaxKind.TemplateMiddle,
	SyntaxKind.TemplateTail,
	SyntaxKind.RegularExpressionLiteral,
]);

/** The string, template and regular expression literals of `source`, in order, less its import specifiers. */
const literals = (source: string): ReadonlyArray<Pick<Token, "kind" | "value">> => {
	const tokens = tokenize(source);
	return tokens
		.filter(({ kind }, index) => LITERALS.has(kind) && tokens[index - 1]?.kind !== SyntaxKind.FromKeyword)
		.map(({ kind, value, cooked = value }) => ({ kind, value: cooked }));
};

describe("the package conversion codemod", () => {
	it("finds the TypeScript 6.0.3 it parses with", () => {
		assert.isTrue(existsSync(TYPESCRIPT_PATH), `${TYPESCRIPT_PATH} is missing`);
	});

	it("has a case for every fixture", () => {
		assert.deepStrictEqual(readdirSync(FIXTURES).sort(), RULES);
	});

	for (const rule of RULES) {
		it(`rewrites ${rule}`, () => {
			const { text, refused, edits } = convertSource(fixture(rule, "before"), "before.ts", TABLE);
			assert.deepStrictEqual(refused, []);
			assert.strictEqual(text, fixture(rule, "after"));
			assert.isAbove(edits, 0);
		});

		it(`keeps every literal of ${rule}`, () => {
			assert.deepStrictEqual(literals(fixture(rule, "after")), literals(fixture(rule, "before")));
		});
	}

	it("reads literals the comparison can tell apart", () => {
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source under test holds a template
		assert.deepStrictEqual(literals('import a from "b";\nf("c", `d${/e/}f`, `g`);\n'), [
			{ kind: SyntaxKind.StringLiteral, value: "c" },
			{ kind: SyntaxKind.TemplateHead, value: "d" },
			{ kind: SyntaxKind.RegularExpressionLiteral, value: "/e/" },
			{ kind: SyntaxKind.TemplateTail, value: "f" },
			{ kind: SyntaxKind.NoSubstitutionTemplateLiteral, value: "g" },
		]);
	});

	it("leaves a file with no old import as it is", () => {
		for (const text of [
			'import * as SemVer from "@effected/sample/SemVer";\nexport const parse = SemVer.parse;\n',
			'import { parse } from "@effected/sample-two";\nexport const a = parse;\n',
			'// import { parse } from "@effected/sample";\nexport const a = \'import("@effected/sample")\';\n',
		]) {
			assert.deepStrictEqual(convertSource(text, "a.ts", TABLE), { text, refused: [], edits: 0 });
		}
	});

	it("rewrites a JSX tag and its closing tag", () => {
		assert.strictEqual(
			convertSource(
				'import { SemVer, sealSpan } from "@effected/sample";\nexport const a = <SemVer x={sealSpan}>sealSpan</SemVer>;\n',
				"a.tsx",
				TABLE,
			).text,
			'import * as SemVer from "@effected/sample/SemVer";\nimport * as SpanSeal from "@effected/sample/SpanSeal";\nexport const a = <SemVer.SemVer x={SpanSeal.seal}>sealSpan</SemVer.SemVer>;\n',
		);
	});

	it("keeps an unused import, as a type only when it was one", () => {
		assert.strictEqual(
			convertSource('import { parse } from "@effected/sample";\n', "a.ts", TABLE).text,
			'import * as SemVer from "@effected/sample/SemVer";\n',
		);
		assert.strictEqual(
			convertSource('import type { parse } from "@effected/sample";\n', "a.ts", TABLE).text,
			'import type * as SemVer from "@effected/sample/SemVer";\n',
		);
	});

	it("leaves a root import of the converted package's namespaces alone", () => {
		const text = 'import { Range, SpanSeal } from "@effected/sample";\nSpanSeal.seal(Range);\n';
		assert.deepStrictEqual(convertSource(text, "a.ts", TABLE), { text, refused: [], edits: 0 });
	});

	it("converts an old import beside a root import of namespaces, which it keeps", () => {
		assert.deepStrictEqual(
			convertSource(
				'import { Range } from "@effected/sample";\nimport { sealSpan } from "@effected/sample";\nsealSpan(Range);\n',
				"a.ts",
				TABLE,
			),
			{
				text: 'import { Range } from "@effected/sample";\nimport * as SpanSeal from "@effected/sample/SpanSeal";\nSpanSeal.seal(Range);\n',
				refused: [],
				edits: 2,
			},
		);
	});

	it("leaves a member, a key or a label with a module's name alone", () => {
		const body =
			"x.Range;\nconst a = { Range: 1 };\nclass B { Range = 1 }\ntype C = N.Range;\nRange: for (;;) break Range;\n";
		const { text, refused } = convertSource(
			`import type { InvalidRangeError } from "@effected/sample";\n${body}`,
			"a.ts",
			TABLE,
		);
		assert.deepStrictEqual(refused, []);
		assert.strictEqual(text, `import type * as Range from "@effected/sample/Range";\n${body}`);
	});

	it("passes a namespace's class through a cast that nothing reads from", () => {
		assert.strictEqual(
			convertSource('import { SemVer } from "@effected/sample";\nuse(SemVer as unknown);\n', "a.ts", TABLE).text,
			'import * as SemVer from "@effected/sample/SemVer";\nuse(SemVer.SemVer as unknown);\n',
		);
	});

	const REFUSALS: ReadonlyArray<readonly [shape: string, source: string, reason: string]> = [
		["a re-export", 'export { parse } from "@effected/sample";\n', 'line 1: a re-export of "@effected/sample"'],
		["a star re-export", 'export * from "@effected/sample";\n', 'line 1: a re-export of "@effected/sample"'],
		[
			"a re-export through a local name",
			'import { parse, sealSpan } from "@effected/sample";\nsealSpan(1);\nexport { parse as read };\n',
			"line 3: a re-export of parse",
		],
		[
			"an import() expression",
			'export const load = () => import("@effected/sample");\n',
			'line 1: an import() of "@effected/sample"',
		],
		[
			"an import() type",
			'export type A = import("@effected/sample").SemVer;\n',
			'line 1: an import() of "@effected/sample"',
		],
		["a require", 'const a = require("@effected/sample");\n', 'line 1: a require of "@effected/sample"'],
		["an import assignment", 'import a = require("@effected/sample");\n', 'line 1: a require of "@effected/sample"'],
		[
			"a module mock",
			'import { parse } from "@effected/sample";\nvi.mock("@effected/sample");\nparse("1");\n',
			'line 2: vi.mock of "@effected/sample"',
		],
		[
			"a module augmentation",
			'export {};\ndeclare module "@effected/sample" {}\n',
			'line 2: a module augmentation of "@effected/sample"',
		],
		["a default import", 'import sample from "@effected/sample";\n', 'line 1: a default import of "@effected/sample"'],
		[
			"a namespace import",
			'import * as Sample from "@effected/sample";\n',
			'line 1: a namespace import of "@effected/sample"',
		],
		["a side-effect import", 'import "@effected/sample";\n', 'line 1: a side-effect import of "@effected/sample"'],
		[
			"a comment inside the import",
			'import {\n\t// why\n\tparse,\n} from "@effected/sample";\n',
			"line 1: a comment inside the import statement, which a rewrite would drop",
		],
		[
			"a name the table lacks",
			'import { parse, toString } from "@effected/sample";\nparse(toString);\n',
			"line 1: the table lacks toString",
		],
		[
			"a name the table lacks, from an entry",
			'import { portsFor } from "@effected/sample/node-sync";\nportsFor();\n',
			"line 1: the table lacks portsFor",
		],
		[
			"a top-level binding with the namespace's name",
			'import { parse } from "@effected/sample";\nimport { SemVer } from "semver";\nparse(SemVer);\n',
			"line 2: SemVer is already bound",
		],
		[
			"an inner binding with the namespace's name around a use",
			'import { parse } from "@effected/sample";\nexport const f = (\n\tSemVer: string,\n) => parse(SemVer);\n',
			"line 3: SemVer is already bound",
		],
		[
			"a destructured namespace",
			'import { SemVer } from "@effected/sample";\nconst { parse, fields } = SemVer;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a computed member",
			'import { SemVer } from "@effected/sample";\nexport const f = (k: "parse") => SemVer[k];\n',
			"line 2: SemVer is read by a computed key, and its members are now in two places",
		],
		[
			"a spy on a namespace",
			'import { SemVer } from "@effected/sample";\nvi.spyOn(SemVer, "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a spy on a namespace behind as",
			'import { SemVer } from "@effected/sample";\nvi.spyOn(SemVer as any, "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a destructured namespace behind as",
			'import { SemVer } from "@effected/sample";\nconst { parse: q } = SemVer as any;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a member read behind as",
			'import { SemVer } from "@effected/sample";\n(SemVer as any).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a spy on a namespace behind !",
			'import { SemVer } from "@effected/sample";\nvi.spyOn(SemVer!, "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a destructured namespace behind !",
			'import { SemVer } from "@effected/sample";\nconst { parse: q } = SemVer!;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a member read behind !",
			'import { SemVer } from "@effected/sample";\n(SemVer!).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a spy on a namespace behind satisfies",
			'import { SemVer } from "@effected/sample";\nvi.spyOn(SemVer satisfies object, "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a destructured namespace behind satisfies",
			'import { SemVer } from "@effected/sample";\nconst { parse: q } = SemVer satisfies object;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a member read behind satisfies",
			'import { SemVer } from "@effected/sample";\n(SemVer satisfies object).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a spy on a namespace behind <T>",
			'import { SemVer } from "@effected/sample";\nvi.spyOn(<any>SemVer, "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a destructured namespace behind <T>",
			'import { SemVer } from "@effected/sample";\nconst { parse: q } = <any>SemVer;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a member read behind <T>",
			'import { SemVer } from "@effected/sample";\n(<any>SemVer).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a spy on a namespace behind parentheses",
			'import { SemVer } from "@effected/sample";\nvi.spyOn((SemVer), "parse");\n',
			"line 2: vi.spyOn of SemVer, whose members are now module exports",
		],
		[
			"a destructured namespace behind parentheses",
			'import { SemVer } from "@effected/sample";\nconst { parse: q } = (SemVer);\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a member read behind parentheses",
			'import { SemVer } from "@effected/sample";\n((SemVer)).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a member read behind a double cast",
			'import { SemVer } from "@effected/sample";\n(SemVer as unknown as { parse: () => void }).parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a non-null member read",
			'import { SemVer } from "@effected/sample";\nSemVer!.parse;\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a literal key read behind a cast",
			'import { SemVer } from "@effected/sample";\n(SemVer as any)["parse"];\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a computed key read behind a cast",
			'import { SemVer } from "@effected/sample";\n(SemVer as any)[k];\n',
			"line 2: SemVer is read through a cast, and its members are now in two places",
		],
		[
			"a namespace in an assignment pattern",
			'import { SemVer } from "@effected/sample";\nlet z;\n({ z } = SemVer);\n',
			"line 3: SemVer is destructured, and its members are now in two places",
		],
		[
			"a namespace in a cast assignment pattern",
			'import { SemVer } from "@effected/sample";\nlet z;\n({ z } = SemVer as any);\n',
			"line 3: SemVer is destructured, and its members are now in two places",
		],
		[
			"a namespace as a destructured parameter's default",
			'import { SemVer } from "@effected/sample";\nexport const f = ({ parse: q } = SemVer) => q;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"a namespace as a nested pattern's default",
			'import { SemVer } from "@effected/sample";\nconst { a: { parse: q } = SemVer } = x;\n',
			"line 2: SemVer is destructured, and its members are now in two places",
		],
		[
			"an old import nested in a module declaration",
			'export {};\ndeclare module "x" {\n\timport { parse } from "@effected/sample";\n}\n',
			'line 3: a nested import of "@effected/sample"',
		],
		[
			"a global with a module's name",
			'import type { InvalidRangeError } from "@effected/sample";\nnew Range();\n',
			"line 2: Range is a global here, and the new import would take its name",
		],
		[
			"a global type with a module's name",
			'import type { InvalidRangeError } from "@effected/sample";\nexport type A = Range;\n',
			"line 2: Range is a global here, and the new import would take its name",
		],
		[
			"a shorthand global with a module's name",
			'import type { InvalidRangeError } from "@effected/sample";\nexport const a = { Range };\n',
			"line 2: Range is a global here, and the new import would take its name",
		],
		[
			"a namespace beside an old name in one root import",
			'import { Range, parse } from "@effected/sample";\nparse(Range);\n',
			"line 1: the table lacks Range",
		],
		[
			"a directive above the import, @ts-expect-error",
			'import * as fs from "node:fs";\n// @ts-expect-error: why\nimport { parse } from "@effected/sample";\nparse(fs);\n',
			"line 3: a directive comment above the import statement, which a rewrite would misplace",
		],
		[
			"a directive above the import, biome-ignore",
			'import * as fs from "node:fs";\n// biome-ignore lint/a/b: why\nimport { parse } from "@effected/sample";\nparse(fs);\n',
			"line 3: a directive comment above the import statement, which a rewrite would misplace",
		],
		[
			"a directive above the import, @effect-diagnostics-next-line",
			'import * as fs from "node:fs";\n/* @effect-diagnostics-next-line x:off */\nimport { parse } from "@effected/sample";\nparse(fs);\n',
			"line 3: a directive comment above the import statement, which a rewrite would misplace",
		],
		["a syntax error", 'import { parse } from "@effected/sample";\nparse(;\n', "line 2: ')' expected."],
	];

	for (const [shape, source, reason] of REFUSALS) {
		it(`refuses ${shape}`, () => {
			assert.deepStrictEqual(convertSource(source, "a.ts", TABLE), { text: source, refused: [reason], edits: 0 });
		});
	}

	it("gives every reason for a refusal at once", () => {
		const source = 'export * from "@effected/sample";\nimport a, { nope } from "@effected/sample";\n';
		assert.deepStrictEqual(convertSource(source, "a.ts", TABLE).refused, [
			'line 1: a re-export of "@effected/sample"',
			'line 2: a default import of "@effected/sample"',
			"line 2: the table lacks nope",
		]);
	});

	it("reads a table, with inherited and special optional and an entry written either way", () => {
		assert.deepStrictEqual(
			parseTable({
				package: "@effected/sample",
				special: { NodeSample: "./node" },
				names: { sealSpan: { module: "SpanSeal", member: "seal" } },
			}),
			{
				package: "@effected/sample",
				special: { NodeSample: "node" },
				names: { sealSpan: { module: "SpanSeal", member: "seal" } },
			},
		);
	});

	it("throws on a table with an unknown key, a missing member or a bad module or member name", () => {
		const table = (name: unknown) => ({ package: "@effected/sample", names: { a: name } });
		assert.throws(() => parseTable(table({ module: "A", member: "a", inherit: [] })));
		assert.throws(() => parseTable(table({ module: "A" })));
		assert.throws(() => parseTable(table({ module: "./A", member: "a" })));
		assert.throws(() => parseTable(table({ module: "A", member: "" })));
		assert.throws(() => parseTable(table({ module: "A", member: "a.b" })));
	});
});
