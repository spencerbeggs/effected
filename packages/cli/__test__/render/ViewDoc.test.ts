import { assert, describe, it } from "@effect/vitest";
import { CliLinks, Glyphs, Render } from "@effected/cli-kit";
import { Effect } from "effect";
import type { Level, RunView } from "../../src/render/RunView.js";
import { renderDoc } from "../../src/render/ViewDoc.js";
import { hostile, packageClean, packageCrashedEmpty, packageFailed, packageWarnings, schemaChanges } from "./views.js";

const ESC = "\u001B";
const human = Render.contextOf({ audience: "human" });

const plain = (view: RunView, level: Level = "default", options: { rows?: boolean; compact?: boolean } = {}) =>
	Render.plain(
		renderDoc(view, { level, rows: options.rows ?? true, compact: options.compact ?? false, glyphs: Glyphs.unicode }),
		human,
	).split("\n");

const ansiWithLinks = (view: RunView, mode: "file" | "off") =>
	Effect.map(Effect.provide(Effect.service(CliLinks), CliLinks.layerTest(mode)), (links) =>
		Render.ansi(
			renderDoc(view, { level: "default", rows: true, compact: false, glyphs: Glyphs.unicode }),
			Render.contextOf({ audience: "human", color: "truecolor", links }),
		),
	);

describe("renderDoc", () => {
	it("draws a line per row, the total, then the issues and the verdict, with no timestamp", () => {
		const lines = plain(packageWarnings);
		assert.strictEqual(lines[0], "effected package build @effected/yaml");
		assert.deepStrictEqual(lines.slice(1, 6), [
			"node",
			"  ✓ js     412ms   6 files  61.0 kB  gzip 18.4 kB",
			"  ✓ dts     1.9s   6 files  23.2 kB   gzip 6.1 kB",
			"    total         12 files  84.2 kB  gzip 24.5 kB  (+1.3 kB)",
			"✓ meta  2.3s  3 files",
		]);
		assert.strictEqual(lines.at(-1), "⚠ built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed");
	});

	it("at default the api block has its heading, the CI-fatal warning in full and a line per rolled-up rule", () => {
		const lines = plain(packageWarnings);
		const at = lines.indexOf("api (14 warnings)");
		assert.isAbove(at, 0);
		assert.deepStrictEqual(lines.slice(at + 1, at + 5), [
			'  src/Parser.ts:88:3  ae-forgotten-export  The symbol "Tok" needs to be exported  [fails CI]',
			"  9 × tsdoc-param-tag-missing-hyphen  src/Lexer.ts",
			"  4 × ae-missing-release-tag  src/Emit.ts",
			"  all 14: dist/prod/issues.json, or --verbose",
		]);
		assert.strictEqual(lines.filter((line) => line.includes("[fails CI]")).length, 1);
	});

	it("a blank line separates the rows from the issues, and a clean run has none", () => {
		const lines = plain(packageWarnings);
		assert.strictEqual(lines[lines.indexOf("✓ meta  2.3s  3 files") + 1], "");
		const clean = plain({ ...packageWarnings, issues: [] });
		assert.strictEqual(clean[clean.indexOf("✓ meta  2.3s  3 files") + 1], clean.at(-1));
		assert.isFalse(clean.includes(""));
	});

	it("a blank line sits on each side of the diffs", () => {
		const lines = plain(schemaChanges);
		assert.strictEqual(lines[lines.indexOf("@@ schemas/effected-toml-1.3.0.json @@") - 1], "");
		assert.strictEqual(lines.at(-2), "");
	});

	it.effect("with links on, a diagnostic's location and its rule are links", () =>
		Effect.gen(function* () {
			const out = yield* ansiWithLinks(packageWarnings, "file");
			assert.include(out, `${ESC}]8;;file:///repo/packages/yaml/src/Parser.ts`);
			assert.include(out, `${ESC}]8;;https://api-extractor.com/pages/messages/ae-forgotten-export/`);
		}),
	);

	it.effect("with file links off, the location is plain text", () =>
		Effect.gen(function* () {
			const out = yield* ansiWithLinks(packageWarnings, "off");
			assert.notInclude(out, `${ESC}]8;;file:`);
			assert.include(out, "src/Parser.ts:88:3");
		}),
	);

	it("rows: false leaves the header and the rows out and keeps the issues and the verdict", () => {
		const lines = plain(packageWarnings, "default", { rows: false });
		assert.isFalse(lines.some((line) => line.startsWith("effected package build") || line.includes("✓ js")));
		assert.include(lines, "api (14 warnings)");
		assert.strictEqual(lines.at(-1), "⚠ built in 4.7s: 0 errors, 15 warnings (1 fails CI), 5 suppressed");
	});

	it("rows: false parts the report from the live frame above it with a blank line, unless it is the verdict alone", () => {
		assert.strictEqual(plain(packageWarnings, "default", { rows: false })[0], "");
		assert.deepStrictEqual(plain(packageClean, "default", { rows: false }), ["✓ built in 4.7s: 0 errors, 0 warnings"]);
		assert.notStrictEqual(plain(packageWarnings, "quiet", { rows: false })[0], "", "quiet has no frame above it");
	});

	it("compact draws a group on one line", () => {
		assert.include(
			plain(packageWarnings, "default", { compact: true }),
			"✓ node  js 412ms  dts 1.9s  84.2 kB  gzip 24.5 kB  (+1.3 kB)",
		);
	});

	it("an unchanged row and a rollup take their marks from the glyph set", () => {
		const drawn = (view: RunView, glyphs: typeof Glyphs.unicode) =>
			Render.plain(
				renderDoc(view, { level: "default", rows: true, compact: false, glyphs }),
				Render.contextOf({ audience: "human", glyphs }),
			);
		assert.match(drawn(schemaChanges, Glyphs.unicode), /^ {2}· okfit-config/m);
		assert.match(drawn(schemaChanges, Glyphs.ascii), /^ {2}- +okfit-config/m);
		assert.include(drawn(packageWarnings, Glyphs.ascii), "  9 x tsdoc-param-tag-missing-hyphen");
	});

	it("an unchanged row lines up with a failed one, whatever the glyph set", () => {
		const row = (name: string, state: "unchanged" | "failed" | "done") => ({ id: name, name, state, cells: [] });
		const view: RunView = {
			...schemaChanges,
			groups: schemaChanges.groups.map((group) => ({
				...group,
				rows: [row("one", "unchanged"), row("two", "failed"), row("three", "done")],
			})),
		};
		for (const glyphs of [Glyphs.unicode, Glyphs.ascii]) {
			const lines = Render.plain(
				renderDoc(view, { level: "default", rows: true, compact: false, glyphs }),
				Render.contextOf({ audience: "human", glyphs }),
			).split("\n");
			const column = (name: string) =>
				lines.find((line) => new RegExp(`^ +\\S+ +${name}\\b`).test(line))?.indexOf(name);
			assert.isDefined(column("one"), lines.join("\n"));
			assert.strictEqual(column("two"), column("one"), lines.join("\n"));
			assert.strictEqual(column("three"), column("one"), lines.join("\n"));
		}
	});

	it("quiet draws no header and no row", () => {
		const lines = plain(packageWarnings, "quiet");
		assert.strictEqual(lines[0], "api (14 warnings)");
		assert.include(lines, "1 other warning");
	});

	it("verbose adds the blocks and lists the suppressed diagnostics", () => {
		const lines = plain(packageWarnings, "verbose");
		assert.includeMembers(lines, ["config", "  formats   esm", "files", "suppressed (5)"]);
		assert.isFalse(lines.some((line) => / [x×] /.test(line)));
	});

	it("a failure repeats the first error, and a crash names itself above the verdict", () => {
		assert.isTrue(plain(packageFailed).at(-2)?.startsWith("first error: src/a.ts:3:7"));
		assert.deepStrictEqual(plain(packageCrashedEmpty).slice(-2), [
			"Failed: tsdown exited",
			"✗ failed: 0 errors, 0 warnings",
		]);
	});

	it("diffs follow the rows at default and are left out at quiet", () => {
		assert.include(plain(schemaChanges), "@@ schemas/action-config.json @@");
		assert.isFalse(plain(schemaChanges, "quiet").some((line) => line.startsWith("@@")));
	});

	it("the hostile view renders with no escape character and no repaint sequence", () => {
		assert.notInclude(plain(hostile).join("\n"), ESC);
		const ansi = Render.ansi(
			renderDoc(hostile, { level: "verbose", rows: true, compact: false, glyphs: Glyphs.unicode }),
			Render.contextOf({ audience: "human", color: "truecolor" }),
		);
		assert.notInclude(ansi, "[2J");
		assert.notInclude(ansi, "[31mred");
	});
});
