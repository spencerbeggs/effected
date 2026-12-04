import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { checkRepository, render, scanSpans, telemetrySegment, violations } from "../lib/scripts/span-index.js";

/**
 * The span scanner and index generator (kit telemetry, task 5).
 *
 * @remarks
 * The scanner is a small lexer, so these fixtures pin what it must read (multi-line calls, levels) and what it must
 * ignore (comments, strings, bare function-first `Effect.fn`).
 */
describe("scanSpans", () => {
	it("reads an Effect.fn name at the Info level", () => {
		const sites = scanSpans(
			"yaml",
			"src/Yaml.ts",
			`const parse = Effect.fn("effected.yaml.Yaml.parse")(function* () {});`,
		);
		assert.strictEqual(sites.length, 1);
		assert.deepStrictEqual(sites[0], {
			pkg: "yaml",
			file: "src/Yaml.ts",
			line: 1,
			name: "effected.yaml.Yaml.parse",
			level: "Info",
		});
	});

	it("reads a level from the options argument", () => {
		const sites = scanSpans(
			"bundler",
			"src/Build.ts",
			`x.pipe(Effect.withSpan("effected.bundler.Build.run.emit", { level: "Debug" }));`,
		);
		assert.strictEqual(sites.length, 1);
		assert.strictEqual(sites[0]?.level, "Debug");
		assert.strictEqual(sites[0]?.name, "effected.bundler.Build.run.emit");
	});

	it("reads a Trace level from Effect.fn options", () => {
		const sites = scanSpans("a", "f.ts", `Effect.fn("effected.a.A.b", { level: 'Trace' })`);
		assert.strictEqual(sites[0]?.level, "Trace");
	});

	it("yields name undefined for a template literal and for an identifier", () => {
		const sites = scanSpans("x", "src/X.ts", "Effect.fn(`effected.x.$" + "{n}`)\n\nx.pipe(Effect.withSpan(name))");
		assert.strictEqual(sites.length, 2);
		assert.strictEqual(sites[0]?.name, undefined);
		assert.strictEqual(sites[0]?.line, 1);
		assert.strictEqual(sites[1]?.name, undefined);
		assert.strictEqual(sites[1]?.line, 3);
		const found = violations(sites);
		assert.strictEqual(found.length, 2);
		assert.include(found[0], "src/X.ts:1");
		assert.include(found[1], "src/X.ts:3");
	});

	it("reads a multi-line call with the name on the next line", () => {
		const text = ["const f = Effect.fn(", '\t"effected.m.M.f",', '\t{ level: "Debug" },', ")(function* () {});"].join(
			"\n",
		);
		const sites = scanSpans("m", "src/M.ts", text);
		assert.strictEqual(sites.length, 1);
		assert.strictEqual(sites[0]?.name, "effected.m.M.f");
		assert.strictEqual(sites[0]?.level, "Debug");
		assert.strictEqual(sites[0]?.line, 1);
	});

	it("ignores a call inside a line comment, a block comment and a string", () => {
		const text = [
			`// Effect.fn("effected.c.C.a")`,
			`/* Effect.withSpan("effected.c.C.b") */`,
			`const s = 'Effect.fn("effected.c.C.c")';`,
			`const t = "Effect.fn(\\"effected.c.C.d\\")";`,
			'const u = `Effect.fn("effected.c.C.e")`;',
		].join("\n");
		assert.deepStrictEqual(scanSpans("c", "src/C.ts", text), []);
	});

	it("reads a call inside a template literal expression", () => {
		const sites = scanSpans("t", "src/T.ts", "const s = `a $" + '{Effect.fn("effected.t.T.a")} b`;');
		assert.strictEqual(sites.length, 1);
	});

	it("skips function-first and object-first Effect.fn and Effect.fnUntraced", () => {
		const text = [
			"Effect.fn(function* () {})",
			"Effect.fn((a) => a)",
			"Effect.fn({ x: 1 })",
			"Effect.fn(async () => 1)",
			"Effect.fn(function () {})",
			`Effect.fnUntraced("effected.u.U.a")`,
			`Effect.fnUntraced(function* () {})`,
		].join("\n");
		assert.deepStrictEqual(scanSpans("u", "src/U.ts", text), []);
	});

	it("reads withSpanScoped, makeSpan and useSpan", () => {
		const text = [
			`Effect.withSpanScoped("effected.s.S.a")`,
			`Effect.makeSpan("effected.s.S.b")`,
			`Effect.useSpan("effected.s.S.c", f)`,
		].join("\n");
		const names = scanSpans("s", "src/S.ts", text).map((site) => site.name);
		assert.deepStrictEqual(names, ["effected.s.S.a", "effected.s.S.b", "effected.s.S.c"]);
	});

	it("does not mistake a longer identifier for Effect", () => {
		assert.deepStrictEqual(scanSpans("e", "src/E.ts", `MyEffect.fn("effected.e.E.a")`), []);
	});

	it("survives a regex literal holding a quote", () => {
		const text = [`const r = /["']/g;`, `Effect.fn("effected.r.R.a")`].join("\n");
		assert.strictEqual(scanSpans("r", "src/R.ts", text).length, 1);
	});
});

describe("violations", () => {
	const site = (name: string | undefined, pkg = "yaml", line = 1) =>
		({ pkg, file: "src/F.ts", line, name, level: "Info" }) as const;

	it("accepts a well-formed name", () => {
		assert.deepStrictEqual(violations([site("effected.yaml.Yaml.parse")]), []);
	});

	it("reports a missing package prefix", () => {
		const found = violations([site("Yaml.parse")]);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "effected.yaml.");
		assert.include(found[0], "src/F.ts:1");
	});

	it("reports a name used at two sites", () => {
		const found = violations([
			site("effected.yaml.Yaml.parse", "yaml", 1),
			site("effected.yaml.Yaml.parse", "yaml", 9),
		]);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "duplicate");
	});

	it("reports one name used in two different packages", () => {
		const found = violations([
			site("effected.yaml.Shared.run", "yaml", 3),
			site("effected.yaml.Shared.run", "toml", 7),
		]);
		assert.isTrue(found.some((line) => line.includes("duplicate") && line.includes("effected.yaml.Shared.run")));
	});

	it("maps a hyphenated package to an underscore segment", () => {
		assert.strictEqual(telemetrySegment("cli-kit"), "cli_kit");
		assert.deepStrictEqual(violations([site("effected.cli_kit.CliRuntime.main", "cli-kit")]), []);
		assert.isAbove(violations([site("effected.cli-kit.CliRuntime.main", "cli-kit")]).length, 0);
	});

	it("reports a character outside the allowed set", () => {
		const found = violations([site("effected.yaml.Yaml-parse")]);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "character");
	});
});

describe("render", () => {
	const sites = [
		{ pkg: "yaml", file: "src/B.ts", line: 4, name: "effected.yaml.B.run", level: "Debug" },
		{ pkg: "yaml", file: "src/A.ts", line: 2, name: "effected.yaml.A.run", level: "Info" },
	] as const;

	it("is byte-deterministic regardless of input order", () => {
		assert.strictEqual(render("yaml", sites), render("yaml", [...sites].reverse()));
	});

	it("renders a heading, a sorted compact table and a trailing newline", () => {
		const out = render("yaml", sites);
		assert.match(out, /^# /);
		assert.isTrue(out.endsWith("\n"));
		assert.isFalse(out.includes("\r"));
		assert.isBelow(out.indexOf("effected.yaml.A.run"), out.indexOf("effected.yaml.B.run"));
		assert.include(out, "| Name | Level | File |");
	});
});

describe("the repository", () => {
	it("has no span problems and a committed index that matches", () => {
		const { sites, problems } = checkRepository(fileURLToPath(new URL("../", import.meta.url)));
		assert.isAbove(sites.length, 500, "the scan found the kit's spans");
		assert.deepStrictEqual(problems, []);
	});
});
