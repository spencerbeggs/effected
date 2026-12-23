import { assert, describe, it } from "@effect/vitest";
import { GithubAnnotation, Glyphs } from "@effected/cli-kit";
import { renderLines } from "../../src/render/Lines.js";
import type { Level, RunView } from "../../src/render/RunView.js";
import {
	actionCheckDrift,
	actionClean,
	hostile,
	hyphens,
	packageClean,
	packageCrashedEmpty,
	packageFailed,
	packageWarnings,
	releaseTags,
	schemaChanges,
	schemaDrift,
	suppressedIssues,
} from "./views.js";

const plain = (view: RunView, level: Level = "default", compact = true) =>
	renderLines(view, { level, mode: "plain", glyphs: Glyphs.unicode, compact });
const ci = (view: RunView, level: Level = "default") =>
	renderLines(view, { level, mode: "ci", glyphs: Glyphs.unicode, compact: true });
const agent = (view: RunView, level: Level = "default") =>
	renderLines(view, { level, mode: "agent", glyphs: Glyphs.ascii, compact: true });

const HEADER = "effected package build @effected/yaml  2026-12-03T14:02:11Z";
const NODE = "✓ node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)";
const META = "✓ meta  2.3s  3 files";
const ROLLDOWN = "warn  src/index.ts  MIXED_EXPORTS  Entry module uses named and default exports together";
const FATAL = '  src/Parser.ts:88:3  ae-forgotten-export  The symbol "Tok" needs to be exported  [fails CI]';
const VERDICT = "⚠ built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed";
const FULL_API = [
	FATAL,
	...hyphens.map(
		(issue) =>
			`  src/Lexer.ts:${issue.line}  tsdoc-param-tag-missing-hyphen  The @param block should be followed by a hyphen`,
	),
	...releaseTags.map((issue) => `  src/Emit.ts:${issue.line}  ae-missing-release-tag  Missing release tag`),
];

describe("renderLines, plain and compact", () => {
	it("a clean package build is a header, one line per group and the verdict", () => {
		assert.deepStrictEqual(plain(packageClean), [HEADER, NODE, META, "✓ built in 4.7s: 0 errors, 0 warnings"]);
	});

	it("at default, warnings follow the rows and the API block rolls up", () => {
		assert.deepStrictEqual(plain(packageWarnings), [
			HEADER,
			NODE,
			META,
			ROLLDOWN,
			"api (14 warnings)",
			FATAL,
			"  9 × tsdoc-param-tag-missing-hyphen  src/Lexer.ts",
			"  4 × ae-missing-release-tag  src/Emit.ts",
			"  all 14: dist/prod/issues.json, or --verbose",
			VERDICT,
		]);
	});

	it("at quiet there is no header and no row, and other warnings are a count", () => {
		assert.deepStrictEqual(plain(packageWarnings, "quiet"), [
			"api (14 warnings)",
			FATAL,
			"  9 × tsdoc-param-tag-missing-hyphen  src/Lexer.ts",
			"  4 × ae-missing-release-tag  src/Emit.ts",
			"  all 14: dist/prod/issues.json, or --verbose",
			"1 other warning",
			VERDICT,
		]);
	});

	it("at verbose the blocks, the suppressed diagnostics and every API warning are listed", () => {
		assert.deepStrictEqual(plain(packageWarnings, "verbose"), [
			HEADER,
			NODE,
			META,
			"config",
			"  formats   esm",
			"  external  effect",
			"files",
			"  node/pkg/index.js  61.0 kB",
			"suppressed (5)",
			...suppressedIssues.map(
				(issue) =>
					`  api-extractor  src/Internal.ts:${issue.line}  ae-internal-missing-underscore  Name should start with an underscore`,
			),
			ROLLDOWN,
			"api (14 warnings)",
			...FULL_API,
			VERDICT,
		]);
	});

	it("a failed build marks its group and repeats the first error second to last", () => {
		const lines = plain(packageFailed);
		assert.deepStrictEqual(lines, [
			HEADER,
			"✗ node  js 412ms  dts failed",
			"error  src/a.ts:3:7  TS2322  Type 'string' is not assignable to type 'number'",
			"error  src/b.ts:9:1  TS2304  Cannot find name 'x'",
			"first error: src/a.ts:3:7  TS2322  Type 'string' is not assignable to type 'number'",
			"✗ failed in 1.2s: 2 errors, 0 warnings",
		]);
		assert.isTrue(lines.at(-2)?.startsWith("first error:"));
	});

	it("a crash before any pass is the header, the failure and the verdict", () => {
		assert.deepStrictEqual(plain(packageCrashedEmpty), [
			HEADER,
			"Failed: tsdown exited",
			"✗ failed: 0 errors, 0 warnings",
		]);
	});

	it("an action build is a line per step and one for the entries", () => {
		assert.deepStrictEqual(plain(actionClean), [
			"effected action build silk-router-action  2026-12-03T14:02:11Z",
			"✓ validate  action.yml",
			"✓ action  main 310ms  post 120ms  500.3 kB  gzip 119.1 kB  (-2.0 kB)",
			"✓ persist  .github/actions/local",
			"✓ built 2 entries in 525ms: 0 errors, 0 warnings",
		]);
	});

	it("a check that found drift lists it above the hint and the verdict", () => {
		assert.deepStrictEqual(plain(actionCheckDrift).slice(3), [
			"check",
			"  dist       changed  main.js",
			"  persisted  changed  main.js",
			"  persisted  missing  workers/resolve.js",
			"rebuild and commit: effected action build",
			"✗ check failed in 525ms: 3 files differ from the committed build",
		]);
	});

	it("a check that found none says so", () => {
		const lines = plain({ ...actionCheckDrift, check: { drift: [] }, hints: [] });
		assert.deepStrictEqual(lines.slice(3, 5), ["check", "  matches the committed build"]);
	});

	it("a group with no total lists its rows, counts the skipped ones and gives a failed row its reason", () => {
		assert.deepStrictEqual(plain(schemaDrift), [
			"effected schema check schemastore.config.ts  2026-12-03T14:02:11Z",
			"schemas  (1 unchanged)",
			"  ✗ effected-toml  1.3.0  contract     drift  a contract change needs a version bump",
			"  ◯ action-config  2.0.1  annotations  held",
			"error  schemas/effected-toml-1.3.0.json  contract-drift  effected-toml 1.3.0 changed its contract",
			"first error: schemas/effected-toml-1.3.0.json  contract-drift  effected-toml 1.3.0 changed its contract",
			"bump the version, or pass --allow=contract",
			"✗ drift in 210ms: 1 drift, 1 held",
		]);
	});

	it("an unchanged row has its own mark, and a list counts it without listing it", () => {
		assert.include(plain(schemaChanges), "schemas  (1 unchanged)");
		assert.isFalse(plain(schemaChanges).some((line) => line.includes("okfit-config")));
		const row = (glyphs: typeof Glyphs.unicode) =>
			renderLines(schemaChanges, { level: "default", mode: "plain", glyphs, compact: false }).find((line) =>
				line.includes("okfit-config"),
			);
		assert.match(row(Glyphs.unicode) ?? "", /^ {2}· okfit-config/);
		assert.match(row(Glyphs.ascii) ?? "", /^ {2}- +okfit-config/);
	});

	it("a group whose every row is unchanged is not drawn as a success", () => {
		const row = { id: "a", name: "a", state: "unchanged", cells: [] } as const;
		const lines = plain({ ...packageClean, groups: [{ id: "g", title: "g", rows: [row] }] });
		assert.strictEqual(lines[1], "· g");
	});

	it("a right-aligned last column ends at the same place on every row", () => {
		const row = (name: string, text: string) =>
			({ id: name, name, state: "done", cells: [{ text, align: "right" }] }) as const;
		const lines = plain(
			{ ...packageClean, groups: [{ id: "g", title: "g", rows: [row("a", "9 kB"), row("b", "100 kB")] }] },
			"default",
			false,
		);
		assert.deepStrictEqual(lines.slice(2, 4), ["  ✓ a    9 kB", "  ✓ b  100 kB"]);
	});

	it("an ASCII rollup counts with the ASCII mark", () => {
		const lines = renderLines(packageWarnings, {
			level: "default",
			mode: "plain",
			glyphs: Glyphs.ascii,
			compact: true,
		});
		assert.include(lines, "  9 x tsdoc-param-tag-missing-hyphen  src/Lexer.ts");
	});

	it("diffs print only at verbose, whole, with tabs expanded", () => {
		assert.isFalse(plain(schemaChanges).some((line) => line.startsWith("@@")));
		const lines = plain(schemaChanges, "verbose");
		const at = lines.indexOf("@@ schemas/action-config.json @@");
		assert.deepStrictEqual(lines.slice(at, at + 4), [
			"@@ schemas/action-config.json @@",
			'   "type": "object",',
			'-"description": "old"',
			'+"description": "new"',
		]);
	});

	it("without compact, a group is a title, an aligned line per row and its total", () => {
		assert.deepStrictEqual(plain(packageClean, "default", false), [
			HEADER,
			"node",
			"  ✓ js     412ms   6 files  61.0 kB  gzip 18.4 kB",
			"  ✓ dts     1.9s   6 files  23.2 kB   gzip 6.1 kB",
			"    total         12 files  84.2 kB  gzip 24.5 kB  (+1.3 kB)",
			META,
			"✓ built in 4.7s: 0 errors, 0 warnings",
		]);
	});
});

describe("renderLines, ci", () => {
	it("prints each diagnostic once, as an annotation, and groups the files block", () => {
		const lines = ci(packageWarnings);
		assert.deepStrictEqual(lines.slice(0, 8), [
			HEADER,
			NODE,
			META,
			"::group::files",
			"  node/pkg/index.js  61.0 kB",
			"::endgroup::",
			"::warning title=MIXED_EXPORTS,file=src/index.ts::Entry module uses named and default exports together",
			'::warning title=ae-forgotten-export,file=/repo/packages/yaml/src/Parser.ts,line=88,col=3::The symbol "Tok" needs to be exported [fails CI]',
		]);
		assert.strictEqual(lines.filter((line) => line.startsWith("::warning ")).length, 15);
		assert.strictEqual(
			lines[8],
			GithubAnnotation.format(
				{ level: "warning", title: "tsdoc-param-tag-missing-hyphen", file: "src/Lexer.ts", line: 10 },
				"The @param block should be followed by a hyphen",
			),
		);
		assert.isFalse(lines.some((line) => line.startsWith("api (") || / [x×] /.test(line)));
		assert.strictEqual(lines.at(-1), VERDICT);
	});

	it("at verbose every block and the suppressed diagnostics are grouped", () => {
		const lines = ci(packageWarnings, "verbose");
		assert.includeMembers([...lines], ["::group::config", "::group::files", "::group::suppressed (5)"]);
		assert.strictEqual(lines.filter((line) => line === "::endgroup::").length, 3);
	});

	it("puts each diff in a collapsed group at default", () => {
		const lines = ci(schemaChanges);
		const at = lines.indexOf("::group::diff schemas/action-config.json");
		assert.isAbove(at, 0);
		assert.strictEqual(lines[at + 1], "@@ schemas/action-config.json @@");
		assert.strictEqual(lines[at + 5], "::endgroup::");
	});

	it("an error is an error annotation, and the first error line still follows", () => {
		const lines = ci(packageFailed);
		assert.include(
			[...lines],
			"::error title=TS2322,file=src/a.ts,line=3,col=7::Type 'string' is not assignable to type 'number'",
		);
		assert.isTrue(lines.at(-2)?.startsWith("first error: src/a.ts:3:7"));
	});
});

describe("renderLines, agent", () => {
	it("uses the ASCII marks, rolls nothing up and ends the verdict with the issues path", () => {
		assert.deepStrictEqual(agent(packageWarnings), [
			HEADER,
			"[ok] node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)",
			"[ok] meta  2.3s  3 files",
			ROLLDOWN,
			"api (14 warnings)",
			...FULL_API,
			"[warn] built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed  dist/prod/issues.json",
		]);
	});

	it("only the agent's verdict carries the issues path", () => {
		assert.isFalse(plain(packageWarnings).at(-1)?.endsWith("issues.json"));
	});
});

describe("renderLines over hostile text", () => {
	const every = [
		...(["quiet", "default", "verbose"] as const).flatMap((level) => [plain(hostile, level), agent(hostile, level)]),
	];

	it("no line of any mode contains an escape character", () => {
		for (const lines of [...every, ci(hostile), ci(hostile, "verbose")]) {
			assert.isFalse(lines.some((line) => line.includes("\u001b")));
		}
	});

	it("no plain or agent line contains a carriage return or a line feed", () => {
		for (const lines of every) assert.isFalse(lines.some((line) => /[\r\n]/.test(line)));
	});

	it("in ci, the only workflow command is the diagnostic's own annotation", () => {
		const lines = ci(hostile);
		const commands = lines.filter((line) => line.trimStart().startsWith("::"));
		assert.deepStrictEqual(commands, ["::error file=a`b.ts::::error::x|y z"]);
		assert.isFalse(lines.some((line) => /[\r\n]/.test(line)));
	});

	it("in ci, text that holds a runner command mid-line cannot open one", () => {
		const view: RunView = {
			...hostile,
			subject: "evil ##[error]boom",
			notices: ["waiting ##[add-mask]a"],
			hints: ["try ##[warning]this"],
			failure: "died ##[add-mask]e",
		};
		for (const level of ["quiet", "default", "verbose"] as const) {
			const lines = ci(view, level);
			assert.isFalse(
				lines.some((line) => line.includes("##[")),
				level,
			);
		}
		assert.isTrue(ci(view).some((line) => line.includes("boom")));
	});

	it("the escape sequence's own text is removed with it", () => {
		assert.include([...plain(hostile)], "error  a`b.ts  ::error::x|y z");
		assert.strictEqual(plain(hostile)[0], "effected package build @scope/red  2026-12-03T14:02:11Z");
	});
});
