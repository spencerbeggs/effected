import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, beforeAll, describe, it } from "vitest";
import {
	SEMCONV,
	checkRepository,
	classifyTelemetryFile,
	generateRepository,
	moduleNames,
	readRegistry,
	render,
	renderAll,
	resolveFamilies,
	scanAttrShadows,
	scanAttributes,
	scanExportedInterfaces,
	scanExportedVeils,
	scanMetricFamilies,
	scanMetricTags,
	scanMetrics,
	scanSpans,
	scanUntaggedUpdates,
	scanUnusedSealAllows,
	sourceFiles,
	telemetrySegment,
	violations,
} from "../lib/scripts/span-index.js";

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
			protection: "bare",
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
		const found = violations(sites).filter((line) => line.includes("a span name must be"));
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
		({ pkg, file: "src/F.ts", line, name, level: "Info", protection: "sealed" }) as const;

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
		{ pkg: "yaml", file: "src/B.ts", line: 4, name: "effected.yaml.B.run", level: "Debug", protection: "veiled" },
		{ pkg: "yaml", file: "src/A.ts", line: 2, name: "effected.yaml.A.run", level: "Info", protection: "sealed" },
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
		assert.include(out, "| Name | Level | Exit | File |");
	});

	it("shows how each span's exit is protected, with the reason of an exempt one", () => {
		const exempt = {
			pkg: "yaml",
			file: "src/C.ts",
			line: 1,
			name: "effected.yaml.C.run",
			level: "Info",
			protection: "unread",
			sealExempt: "sealed in D.ts | E.ts",
		} as const;
		const out = render("yaml", [...sites, exempt]);
		assert.include(out, "| `effected.yaml.A.run` | Info | sealed | `src/A.ts` |");
		assert.include(out, "| `effected.yaml.B.run` | Debug | veiled | `src/B.ts` |");
		assert.include(out, "| `effected.yaml.C.run` | Info | not read: sealed in D.ts \\| E.ts | `src/C.ts` |");
	});
});

describe("the seal rule", () => {
	const IMPORTS = [
		`import * as SpanSeal from "@effected/telemetry/SpanSeal";`,
		`import * as SpanVeil from "@effected/telemetry/SpanVeil";`,
		`import * as OutputVeil from "@effected/commands/OutputVeil";`,
	].join("\n");
	/** The protection of each span of `code`, by the last part of its name, under the kit's imports. */
	const read = (code: string, imports = IMPORTS, veils?: ReadonlySet<string>): Record<string, string> =>
		Object.fromEntries(
			scanSpans("a", "packages/a/src/A.ts", `${imports}\n${code}`, veils).map((site) => [
				site.name?.split(".").at(-1) ?? "(none)",
				site.protection,
			]),
		);
	const fn = (rest: string) => read(`const f = Effect.fn("effected.a.A.f")(${rest});`).f;
	const pipe = (steps: string) => read(`const x = self.pipe(${steps}, Effect.withSpan("effected.a.A.f"));`).f;

	it("reads a seal or a veil among the pipeables of Effect.fn", () => {
		assert.strictEqual(fn("function* () {}, SpanSeal.seal"), "sealed");
		assert.strictEqual(fn("function* () {\n\treturn 1;\n}, SpanSeal.seal, "), "sealed");
		assert.strictEqual(fn("function* <A, E>(a: Map<A, E>): Fn<A, E> {}, SpanSeal.seal"), "sealed");
		assert.strictEqual(fn("function* () {}, Effect.scoped, SpanSeal.seal"), "sealed");
		assert.strictEqual(fn("function* () {}, /* why */ SpanSeal.seal // last\n"), "sealed");
		assert.strictEqual(fn("body, SpanVeil.veil(standIn)"), "veiled");
		assert.strictEqual(fn("body, SpanVeil.veil((e) => (e instanceof X ? X.make({ a: 1 }) : e))"), "veiled");
		assert.strictEqual(fn("body, OutputVeil.veil(standIn)"), "veiled");
		assert.strictEqual(fn("body, OutputVeil.veil()"), "veiled");
		assert.deepStrictEqual(read(`Effect.fn("effected.a.A.f", { level: "Debug" })<[a: B], C>(body, SpanSeal.seal)`), {
			f: "sealed",
		});
	});

	it("reads a seal or a veil before Effect.withSpan in its pipeline", () => {
		assert.strictEqual(pipe("SpanSeal.seal"), "sealed");
		assert.strictEqual(pipe("Effect.asVoid, SpanSeal.seal"), "sealed");
		assert.strictEqual(pipe("Effect.asVoid, SpanVeil.veil(standIn)"), "veiled");
		assert.deepStrictEqual(
			read(
				[
					`pipe(self, SpanSeal.seal, Effect.withSpan("effected.a.A.data"));`,
					`self.pipe(Effect.asVoid).pipe(SpanSeal.seal)\n\t.pipe(Effect.withSpan("effected.a.A.chain", { level: "Debug" }));`,
					`self.pipe(SpanSeal.seal, Effect.withSpanScoped("effected.a.A.scoped"));`,
				].join("\n"),
			),
			{ data: "sealed", chain: "sealed", scoped: "sealed" },
		);
	});

	it("reports a site with neither", () => {
		assert.strictEqual(fn("function* () {}"), "bare");
		assert.strictEqual(fn("function* () {}, Effect.scoped"), "bare");
		assert.strictEqual(pipe("Effect.asVoid"), "bare");
		// Last only: a later step the reader cannot follow may open a span of its own and take the seal.
		assert.strictEqual(fn("function* () {}, SpanSeal.seal, Effect.scoped"), "bare");
		assert.strictEqual(pipe("SpanSeal.seal, traced(1)"), "bare");
		assert.strictEqual(pipe("SpanSeal.seal, Effect.asVoid"), "bare");
		assert.deepStrictEqual(
			read(
				[
					`self.pipe(Effect.withSpan("effected.a.A.first"), SpanSeal.seal);`,
					`Effect.withSpan(self, "effected.a.A.dataFirst");`,
					`pipe(SpanSeal.seal, Effect.withSpan("effected.a.A.self"));`,
				].join("\n"),
			),
			{ first: "bare", dataFirst: "bare", self: "bare" },
		);
	});

	it("takes no seal from a string, a comment, another call's arguments or a nested function", () => {
		assert.strictEqual(fn("function* () {}, 'SpanSeal.seal'"), "bare");
		assert.strictEqual(fn("function* () {} /* , SpanSeal.seal */"), "bare");
		assert.strictEqual(fn("function* () {}, // SpanSeal.seal\n Effect.scoped"), "bare");
		assert.strictEqual(fn("function* () {}, Effect.tap(SpanSeal.seal)"), "bare");
		assert.strictEqual(fn("function* () {}, wrap(SpanVeil.veil(standIn))"), "bare");
		assert.strictEqual(fn("function* () { yield* self.pipe(SpanSeal.seal); }"), "bare");
		assert.strictEqual(fn("SpanSeal.seal"), "bare");
		assert.strictEqual(fn("body, other.SpanSeal.seal"), "bare");
		assert.strictEqual(pipe("Effect.flatMap(() => next.pipe(SpanSeal.seal))"), "bare");
	});

	it("keeps nested spans apart, whichever of the two is sealed", () => {
		const nested = (inner: string, outer: string) =>
			read(
				`Effect.fn("effected.a.A.outer")(function* () {\n\tyield* Effect.fn("effected.a.A.inner")(body${inner})();\n}${outer});`,
			);
		assert.deepStrictEqual(nested(", SpanSeal.seal", ""), { outer: "bare", inner: "sealed" });
		assert.deepStrictEqual(nested("", ", SpanSeal.seal"), { outer: "sealed", inner: "bare" });
	});

	it("takes no seal that applies to another span", () => {
		assert.deepStrictEqual(
			read(`self.pipe(SpanSeal.seal, Effect.withSpan("effected.a.A.inner"), Effect.withSpan("effected.a.A.outer"));`),
			{ inner: "sealed", outer: "bare" },
		);
		assert.strictEqual(fn(`body, SpanSeal.seal, Effect.withSpan("effected.a.A.inner")`), "bare");
		assert.strictEqual(pipe("SpanSeal.seal, Effect.withParentSpan(other)"), "bare");
		assert.strictEqual(pipe("SpanSeal.seal, Effect.provideService(Tracer.ParentSpan, other)"), "bare");
		assert.strictEqual(pipe(`SpanSeal.seal, (self) => self.pipe(Effect.withSpan("effected.a.A.inner"))`), "bare");
	});

	it("takes a veil only as the last step inside the span", () => {
		assert.strictEqual(pipe("SpanVeil.veil(standIn), SpanVeil.unveil"), "bare");
		assert.strictEqual(pipe("SpanVeil.veil(standIn), Effect.andThen(secret)"), "bare");
		assert.strictEqual(fn("body, SpanVeil.veil(standIn), Effect.scoped"), "bare");
		assert.strictEqual(fn("body, SpanVeil.veil"), "bare");
		assert.deepStrictEqual(read(`self.pipe(SpanVeil.veil(standIn), Effect.withSpanScoped("effected.a.A.scoped"));`), {
			scoped: "bare",
		});
	});

	it("recognises the functions by their import, under an alias, never by name alone", () => {
		const site = `Effect.fn("effected.a.A.f")(body, SpanSeal.seal)`;
		assert.strictEqual(read(site).f, "sealed");
		assert.strictEqual(read(site, "").f, "bare");
		assert.strictEqual(read(site, `import * as SpanSeal from "./SpanSeal.js";`).f, "bare");
		assert.strictEqual(read(`const g = (SpanSeal: Wrap) => ${site};`).f, "bare");
		assert.strictEqual(read(site, `import * as SpanSeal from "@effected/telemetry/SpanVeil";`).f, "bare");
		assert.strictEqual(
			read(`Effect.fn("effected.a.A.f")(body, S.seal)`, `import * as S from "@effected/telemetry/SpanSeal";`).f,
			"sealed",
		);
	});

	it("reports a span sealed or veiled by a name imported from the package", () => {
		const imports = `import { sealSpan, seal, veil } from "@effected/telemetry";`;
		for (const step of ["sealSpan", "seal", "veil(standIn)"])
			assert.strictEqual(read(`Effect.fn("effected.a.A.f")(body, ${step})`, imports).f, "bare", step);
		assert.strictEqual(
			read(`Effect.fn("effected.a.A.f")(body, seal)`, `import { seal } from "@effected/telemetry/SpanSeal";`).f,
			"bare",
		);
	});

	it("resolves a veil bound to a const, in the file or exported by another", () => {
		const site = `Effect.fn("effected.a.A.f")(body, hidden)`;
		assert.strictEqual(read(`const hidden = SpanVeil.veil(standIn);\n${site}`).f, "veiled");
		assert.strictEqual(read(`const hidden: Veil = OutputVeil.veil(standIn);\n${site}`).f, "veiled");
		assert.strictEqual(read(`let hidden = SpanVeil.veil(standIn);\n${site}`).f, "bare");
		assert.strictEqual(read(`const hidden = wrap(standIn);\n${site}`).f, "bare");
		assert.strictEqual(read(`const hidden = SpanVeil.veil(standIn);\nconst g = (hidden: Wrap) => ${site};`).f, "bare");

		const exported = new Set(
			scanExportedVeils(
				"packages/a/src/internal/veils.ts",
				`${IMPORTS}\nexport const hidden = SpanVeil.veil(standIn);\nexport const plain = wrap(SpanVeil.veil(standIn));\nconst local = SpanVeil.veil(standIn);`,
			),
		);
		assert.deepStrictEqual([...exported], ["packages/a/src/internal/veils#hidden"]);
		const from = (path: string, name = "hidden") =>
			read(site, `import { ${name === "hidden" ? name : `${name} as hidden`} } from "${path}";`, exported).f;
		assert.strictEqual(from("./internal/veils.js"), "veiled");
		assert.strictEqual(from("./internal/veils.js", "plain"), "bare");
		assert.strictEqual(from("./veils.js"), "bare");
	});

	it("reads a generator body that returns the sealed or veiled effect itself", () => {
		const veiled = (body: string) =>
			read(`const veiled = SpanVeil.veil(standIn);\nEffect.fn("effected.a.A.f")(function* <A>(a: A) {${body}});`).f;
		assert.strictEqual(veiled("const fs = yield* FileSystem.FileSystem; return yield* veiled(work(a));"), "veiled");
		assert.strictEqual(veiled("yield* prepare(a); return yield* SpanSeal.seal(work(a));"), "sealed");
		// A failure raised before the veil, a second return, and a value made of the veiled one all reach the span.
		assert.strictEqual(veiled("yield* prepare(a); return yield* veiled(work(a));"), "bare");
		assert.strictEqual(veiled("if (a) return secret; return yield* SpanSeal.seal(work(a));"), "bare");
		assert.strictEqual(veiled("if (a) { return secret; } return yield* SpanSeal.seal(work(a));"), "bare");
		assert.strictEqual(veiled("return yield* SpanSeal.seal(work(a)).pipe(Effect.as(secret));"), "bare");
		assert.strictEqual(veiled("return yield* wrap(SpanSeal.seal(work(a)));"), "bare");
		assert.strictEqual(veiled("yield* SpanSeal.seal(work(a));"), "bare");
	});

	it("reports a bare site, naming file, line and span", () => {
		const found = violations(scanSpans("a", "packages/a/src/A.ts", `\nEffect.fn("effected.a.A.f")(function* () {});`));
		assert.strictEqual(found.length, 1);
		assert.include(found[0], 'packages/a/src/A.ts:2: span "effected.a.A.f" is neither sealed nor veiled');
	});

	describe("span-seal-allow", () => {
		const VALUE = `resolver({ trace: Effect.fn("effected.a.A.f") });`;
		const problems = (code: string) => {
			const text = `${IMPORTS}\n${code}`;
			const sites = scanSpans("a", "packages/a/src/A.ts", text);
			return [...violations(sites), ...scanUnusedSealAllows("packages/a/src/A.ts", text, sites)];
		};

		it("exempts, with a reason, only a span whose body is applied elsewhere", () => {
			for (const site of [
				VALUE,
				`Effect.useSpan("effected.a.A.f", (span) => work(span));`,
				`const span = Effect.makeSpan("effected.a.A.f");`,
				`const traced = Effect.withSpan("effected.a.A.f");`,
			]) {
				const unexplained = problems(site);
				assert.strictEqual(unexplained.length, 1, site);
				assert.include(unexplained[0], "applied where the scanner cannot see");
				assert.deepStrictEqual(problems(`\t// span-seal-allow: sealed in B.ts\n${site}`), [], site);
			}
		});

		it("needs a reason", () => {
			const found = problems(`// span-seal-allow:  \n${VALUE}`);
			assert.strictEqual(found.length, 1);
			assert.include(found[0], "needs a reason");
		});

		it("does not excuse a bare site, and is itself refused there", () => {
			const found = problems(`// span-seal-allow: no secret here\nEffect.fn("effected.a.A.f")(body);`);
			assert.strictEqual(found.length, 2);
			assert.include(found[0], "neither sealed nor veiled");
			assert.include(found[1], "packages/a/src/A.ts:4: span-seal-allow exempts nothing");
		});

		it("is refused above a protected site, above no site and two lines up, and is not read from a string", () => {
			const exemptsNothing = (code: string) => problems(code).filter((line) => line.includes("exempts nothing")).length;
			assert.strictEqual(exemptsNothing(`// span-seal-allow: r\nEffect.fn("effected.a.A.f")(body, SpanSeal.seal);`), 1);
			assert.strictEqual(exemptsNothing("// span-seal-allow: r\nconst x = 1;"), 1);
			assert.strictEqual(problems(`// span-seal-allow: r\n\n${VALUE}`).length, 2);
			assert.strictEqual(exemptsNothing("const doc = `\n// span-seal-allow: r\n`;"), 0);
		});

		it("is reported by the repository check when it exempts nothing", () => {
			const root = repository({ "packages/kit/src/K.ts": "// span-seal-allow: stale\nexport const x = 1;\n" });
			try {
				assert.isTrue(
					checkRepository(root).problems.some((p) =>
						p.includes("packages/kit/src/K.ts:1: span-seal-allow exempts nothing"),
					),
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	});
});

describe("the seal rule through the telemetry namespaces", () => {
	const SPELLINGS = {
		"module subpaths": [
			`import * as SpanSeal from "@effected/telemetry/SpanSeal";`,
			`import * as SpanVeil from "@effected/telemetry/SpanVeil";`,
		],
		"the package root": [`import { SpanSeal, SpanVeil } from "@effected/telemetry";`],
		"subpaths under other names": [
			`import * as Seal from "@effected/telemetry/SpanSeal";`,
			`import * as Veil from "@effected/telemetry/SpanVeil";`,
		],
		"the root under other names": [`import { SpanSeal as Seal, SpanVeil as Veil } from "@effected/telemetry";`],
	};
	const read = (imports: ReadonlyArray<string>, code: string, veils?: ReadonlySet<string>): Record<string, string> =>
		Object.fromEntries(
			scanSpans("a", "packages/a/src/A.ts", `${imports.join("\n")}\n${code}`, veils).map((site) => [
				site.name?.split(".").at(-1) ?? "(none)",
				site.protection,
			]),
		);

	for (const [spelling, imports] of Object.entries(SPELLINGS)) {
		const [seal, veil] = spelling.includes("other names") ? ["Seal", "Veil"] : ["SpanSeal", "SpanVeil"];
		const fn = (rest: string) => read(imports, `const f = Effect.fn("effected.a.A.f")(${rest});`).f;
		const pipe = (steps: string) =>
			read(imports, `const x = self.pipe(${steps}, Effect.withSpan("effected.a.A.f"));`).f;

		describe(`imported from ${spelling}`, () => {
			it("reads a seal among the pipeables of Effect.fn and before Effect.withSpan", () => {
				assert.strictEqual(fn(`body, ${seal}.seal`), "sealed");
				assert.strictEqual(pipe(`${seal}.seal`), "sealed");
				assert.strictEqual(read(imports, `const s = ${seal}.seal;\nEffect.fn("effected.a.A.f")(body, s);`).f, "sealed");
			});

			it("reads a veil, inline, bound to a const and under unveiled", () => {
				assert.strictEqual(fn(`body, ${veil}.veil(standIn)`), "veiled");
				assert.strictEqual(pipe(`${veil}.veil(standIn)`), "veiled");
				assert.strictEqual(
					read(imports, `const hidden = ${veil}.veil(standIn);\nEffect.fn("effected.a.A.f")(body, hidden);`).f,
					"veiled",
				);
				assert.strictEqual(
					read(imports, `const g = ${veil}.unveiled(Effect.fn("effected.a.A.f")(body, ${veil}.veil(standIn)));`).f,
					"veiled",
				);
			});

			it("reads a generator body that returns the sealed or veiled effect itself", () => {
				const body = (statements: string) =>
					read(
						imports,
						`const veiled = ${veil}.veil(standIn);\nEffect.fn("effected.a.A.f")(function* <A>(a: A) {${statements}});`,
					).f;
				assert.strictEqual(body(`yield* prepare(a); return yield* ${seal}.seal(work(a));`), "sealed");
				assert.strictEqual(body("return yield* veiled(work(a));"), "veiled");
				assert.strictEqual(body(`return yield* ${seal}.seal(work(a)).pipe(Effect.as(secret));`), "bare");
				assert.strictEqual(body(`return yield* ${veil}.unveiled(work(a));`), "bare");
			});

			it("exports a veil another file applies", () => {
				const exported = new Set(
					scanExportedVeils(
						"packages/a/src/internal/veils.ts",
						`${imports.join("\n")}\nexport const hidden = ${veil}.veil(standIn);`,
					),
				);
				assert.deepStrictEqual([...exported], ["packages/a/src/internal/veils#hidden"]);
			});

			it("still reports a span the file seals nowhere near", () => {
				const code = [
					`Effect.fn("effected.a.A.sealed")(body, ${seal}.seal);`,
					`Effect.fn("effected.a.A.fnBare")(body);`,
					`self.pipe(Effect.asVoid, Effect.withSpan("effected.a.A.pipeBare"));`,
					`self.pipe(${seal}.seal, Effect.asVoid, Effect.withSpan("effected.a.A.notLast"));`,
					`Effect.fn("effected.a.A.uncalled")(body, ${veil}.veil);`,
					`Effect.fn("effected.a.A.unveiled")(body, ${veil}.unveiled);`,
					`Effect.fn("effected.a.A.other")(body, ${seal}.veil(standIn));`,
					`Effect.fn("effected.a.A.swapped")(body, ${veil}.seal);`,
				].join("\n");
				assert.deepStrictEqual(read(imports, code), {
					sealed: "sealed",
					fnBare: "bare",
					pipeBare: "bare",
					notLast: "bare",
					uncalled: "bare",
					unveiled: "bare",
					other: "bare",
					swapped: "bare",
				});
			});
		});
	}

	it("reads OutputVeil.veil from the module subpath, from the package root and under another local name", () => {
		const veiled = (local: string) =>
			`Effect.fn("effected.a.A.f")(body, ${local}.veil(standIn));\nEffect.fn("effected.a.A.g")(body, ${local}.seal);`;
		const expected = { f: "veiled", g: "bare" };
		assert.deepStrictEqual(
			read([`import * as OutputVeil from "@effected/commands/OutputVeil";`], veiled("OutputVeil")),
			expected,
		);
		assert.deepStrictEqual(read([`import { OutputVeil } from "@effected/commands";`], veiled("OutputVeil")), expected);
		assert.deepStrictEqual(read([`import * as V from "@effected/commands/OutputVeil";`], veiled("V")), expected);
		assert.deepStrictEqual(read([`import { OutputVeil as V } from "@effected/commands";`], veiled("V")), expected);
		assert.deepStrictEqual(
			read([`import * as OutputVeil from "@effected/telemetry/OutputVeil";`], veiled("OutputVeil")),
			{
				f: "bare",
				g: "bare",
			},
		);
	});

	it("takes no seal from a look-alike namespace", () => {
		const code = [
			`Effect.fn("effected.a.A.seal")(body, SpanSeal.seal);`,
			`Effect.fn("effected.a.A.veil")(body, SpanVeil.veil(standIn));`,
		].join("\n");
		const bare = { seal: "bare", veil: "bare" };
		assert.deepStrictEqual(read([], code), bare);
		assert.deepStrictEqual(read(["const SpanSeal = { seal: identity };", "const SpanVeil = other;"], code), bare);
		assert.deepStrictEqual(
			read([`import * as SpanSeal from "./SpanSeal.js";`, `import { SpanVeil } from "./veils.js";`], code),
			bare,
		);
		assert.deepStrictEqual(read([`import { SpanSeal, SpanVeil } from "@effected/commands";`], code), bare);
		assert.deepStrictEqual(read([`import * as SpanVeil from "@effected/commands/SpanVeil";`], code), bare);
		assert.deepStrictEqual(read([`import type * as SpanSeal from "@effected/telemetry/SpanSeal";`], code), bare);
		// A parameter shadows the import.
		assert.strictEqual(
			read(
				SPELLINGS["module subpaths"],
				`const g = (SpanSeal: Wrap) => Effect.fn("effected.a.A.f")(body, SpanSeal.seal);`,
			).f,
			"bare",
		);
		assert.strictEqual(
			read([`import * as Other from "other";`], `Effect.fn("effected.a.A.f")(body, Other.seal);`).f,
			"bare",
		);
	});
});

describe("scanAttributes", () => {
	const keys = (text: string) => scanAttributes("github", "src/G.ts", text).map((site) => site.key);

	it("reads a registry member, a computed member, a string literal and a shorthand key", () => {
		const text = [
			"Effect.annotateCurrentSpan(Attr.owner, owner);",
			`Effect.annotateCurrentSpan("http.request.method", "GET");`,
			"Effect.annotateCurrentSpan({ [Attr.repo]: repo, 'file.path': p, owner, name: n });",
		].join("\n");
		assert.deepStrictEqual(keys(text), [
			{ kind: "member", member: "owner" },
			{ kind: "literal", value: "http.request.method" },
			{ kind: "member", member: "repo" },
			{ kind: "literal", value: "file.path" },
			{ kind: "identifier", name: "owner" },
			{ kind: "identifier", name: "name" },
		]);
	});

	it("reads a multi-line object, a nested value and a trailing comma, with the line of each key", () => {
		const text = [
			"Effect.annotateCurrentSpan({",
			"\t[Attr.a]: f({ x: 1, y: [2, 3] }),",
			"\t// a comment, with a comma",
			'\t"b": `t,$' + "{u}`,",
			"});",
		].join("\n");
		const sites = scanAttributes("github", "src/G.ts", text);
		assert.deepStrictEqual(
			sites.map((s) => [s.key, s.line]),
			[
				[{ kind: "member", member: "a" }, 2],
				[{ kind: "literal", value: "b" }, 4],
			],
		);
	});

	it("reads annotateLogs and annotateSpans in the key/value, record and data-first forms", () => {
		const text = [
			"x.pipe(Effect.annotateLogs(Attr.a, 1));",
			"x.pipe(Effect.annotateLogs({ [Attr.b]: 1 }));",
			"Effect.annotateLogs(self, Attr.c, 1);",
			"Effect.annotateSpans(self, { [Attr.d]: 1 });",
			`Effect.annotateSpans("e", 1);`,
		].join("\n");
		assert.deepStrictEqual(keys(text), [
			{ kind: "member", member: "a" },
			{ kind: "member", member: "b" },
			{ kind: "member", member: "c" },
			{ kind: "member", member: "d" },
			{ kind: "literal", value: "e" },
		]);
	});

	it("reports a spread, a variable and a computed non-member as unreadable", () => {
		const text = [
			"Effect.annotateCurrentSpan({ ...base, [Attr.a]: 1 });",
			"Effect.annotateCurrentSpan(fields);",
			"Effect.annotateLogs(effect, annotationRecord(properties));",
			"Effect.annotateCurrentSpan({ [dynamic]: 1 });",
		].join("\n");
		assert.deepStrictEqual(keys(text), [
			{ kind: "unreadable" },
			{ kind: "member", member: "a" },
			{ kind: "unreadable" },
			{ kind: "unreadable" },
			{ kind: "unreadable" },
		]);
	});

	it("reads the attributes object in the options of Effect.fn and Effect.withSpan", () => {
		const text = [
			`Effect.fn("effected.g.G.a", { attributes: { [Attr.a]: 1, "error.type": e } })`,
			`x.pipe(Effect.withSpan("effected.g.G.b", { level: "Debug", attributes: more }))`,
			`Effect.fn("effected.g.G.c", { level: "Debug" })`,
			"Effect.fn(function* () {})",
		].join("\n");
		assert.deepStrictEqual(keys(text), [
			{ kind: "member", member: "a" },
			{ kind: "literal", value: "error.type" },
			{ kind: "unreadable" },
		]);
	});

	it("ignores an annotate call inside a comment, a string and a longer identifier", () => {
		const text = [
			"// Effect.annotateCurrentSpan({ a: 1 })",
			`const s = "Effect.annotateLogs('a', 1)";`,
			"MyEffect.annotateCurrentSpan({ a: 1 });",
		].join("\n");
		assert.deepStrictEqual(scanAttributes("github", "src/G.ts", text), []);
	});

	it("does not change what scanSpans reads", () => {
		const text = `Effect.annotateCurrentSpan({ a: 1 });\nEffect.fn("effected.g.G.a")`;
		assert.strictEqual(scanSpans("g", "src/G.ts", text).length, 1);
	});
});

describe("scanAttributes span options never skipped silently", () => {
	const keys = (text: string) => scanAttributes("github", "src/G.ts", text).map((site) => site.key);
	const unreadable = [{ kind: "unreadable" }];

	it("reports options passed as a variable", () => {
		assert.deepStrictEqual(keys(`Effect.fn("effected.github.A.b", opts)`), unreadable);
	});

	it("reports a spread inside the options object", () => {
		assert.deepStrictEqual(keys(`x.pipe(Effect.withSpan("effected.github.A.b", { ...opts }))`), unreadable);
	});

	it("reports a shorthand attributes property", () => {
		assert.deepStrictEqual(
			keys(`const attributes = { bad: 1 };\nEffect.fn("effected.github.A.b", { attributes, level: "Debug" })`),
			unreadable,
		);
	});

	it("reads a quoted attributes key", () => {
		assert.deepStrictEqual(keys(`Effect.withSpan("effected.github.A.b", { "attributes": { bad: 1, [Attr.a]: 2 } })`), [
			{ kind: "identifier", name: "bad" },
			{ kind: "member", member: "a" },
		]);
	});

	it("does not flag options that are absent, level-only or data-first", () => {
		const text = [
			`Effect.fn("effected.github.A.a")`,
			`Effect.withSpan("effected.github.A.b", { level: "Debug" })`,
			`Effect.withSpan(effect, "effected.github.A.c")`,
		].join("\n");
		assert.deepStrictEqual(keys(text), []);
	});

	it("reads annotateLogsScoped like annotateCurrentSpan", () => {
		assert.deepStrictEqual(keys(`Effect.annotateLogsScoped({ [Attr.a]: 1, b })`), [
			{ kind: "member", member: "a" },
			{ kind: "identifier", name: "b" },
		]);
		assert.deepStrictEqual(keys(`Effect.annotateLogsScoped(Attr.c, 1)`), [{ kind: "member", member: "c" }]);
	});
});

describe("readRegistry", () => {
	it("reads every member and value of the exported Attr object, skipping comments", () => {
		const text = [
			"/** Span attribute and log annotation keys this package emits. */",
			"export const Attr = {",
			"\t/** The owner. */",
			'\towner: "effected.github.owner",',
			"\t// the repo",
			"\t'repo': 'effected.github.repo',",
			"} as const;",
		].join("\n");
		const registry = readRegistry("github", "packages/github/src/internal/telemetry.ts", text);
		assert.deepStrictEqual(
			registry?.entries.map((e) => [e.member, e.value, e.line]),
			[
				["owner", "effected.github.owner", 4],
				["repo", "effected.github.repo", 6],
			],
		);
	});

	it("answers undefined when the text exports no Attr", () => {
		assert.isUndefined(readRegistry("github", "f.ts", "export const Other = {} as const;"));
	});

	it("reads only an Attr that is real code, not one in a doc comment", () => {
		const text = [
			"/**",
			" * ```ts",
			' * export const Attr = { fake: "effected.github.fake" } as const;',
			" * ```",
			" */",
			"export const Attr = {",
			'\treal: "effected.github.real",',
			"} as const;",
		].join("\n");
		const registry = readRegistry("github", "f.ts", text);
		assert.deepStrictEqual(
			registry?.entries.map((e) => e.member),
			["real"],
		);
	});

	it("marks a value that does not end at its string as malformed", () => {
		const registry = readRegistry(
			"github",
			"f.ts",
			[
				"export const Attr = {",
				'\ta: "effected.github.a" + suffix,',
				'\tb: "effected.github.b", // fine',
				'\tc: "effected.github.c" /* fine */,',
				"} as const;",
			].join("\n"),
		);
		assert.deepStrictEqual(
			registry?.entries.map((e) => e.value),
			[undefined, "effected.github.b", "effected.github.c"],
		);
	});
});

describe("classifyTelemetryFile", () => {
	it("answers the registry of a readable file", () => {
		const out = classifyTelemetryFile(
			"github",
			"p/telemetry.ts",
			'export const Attr = { a: "effected.github.a" } as const;',
		);
		assert.strictEqual(out.registry?.entries.length, 1);
		assert.isUndefined(out.problem);
	});

	it("reports a file whose Attr the scanner cannot read, so the package cannot drop out of the rules", () => {
		const out = classifyTelemetryFile(
			"github",
			"packages/github/src/internal/telemetry.ts",
			'export const Attr = Object.freeze({ a: "effected.github.a" });',
		);
		assert.isUndefined(out.registry);
		assert.include(out.problem, "packages/github/src/internal/telemetry.ts");
		assert.include(out.problem, "registry");
	});
});

describe("attribute violations", () => {
	const registry = readRegistry(
		"github",
		"packages/github/src/internal/telemetry.ts",
		'export const Attr = { owner: "effected.github.owner" } as const;',
	);
	const registries = new Map(registry === undefined ? [] : [["github", registry] as const]);
	const check = (text: string, pkg = "github") =>
		violations([], scanAttributes(pkg, `packages/${pkg}/src/G.ts`, text), registries);

	it("accepts a registry member and a SEMCONV literal", () => {
		assert.deepStrictEqual(check(`Effect.annotateCurrentSpan({ [Attr.owner]: o, "http.request.method": "GET" })`), []);
		assert.isTrue(SEMCONV.has("http.request.method"));
		for (const key of [
			"http.response.status_code",
			"server.address",
			"url.template",
			"file.size",
			"error.type",
			"process.exit.code",
		])
			assert.isTrue(SEMCONV.has(key), key);
	});

	it("reports file.path, which records a filesystem location", () => {
		assert.isFalse(SEMCONV.has("file.path"));
		const found = check(`Effect.withSpan("effected.github.A.read", { attributes: { "file.path": path } })`);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], '"file.path"');
		// Control: a semantic-convention key that is not a location passes the same site.
		assert.deepStrictEqual(check(`Effect.withSpan("effected.github.A.read", { attributes: { "file.size": n } })`), []);
	});

	it("reports a kit key written as a string literal", () => {
		const found = check(`Effect.annotateCurrentSpan("effected.github.owner", o)`);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "packages/github/src/G.ts:1");
		assert.include(found[0], "string literal");
	});

	it("reports an unprefixed literal and a bare name outside the allowlist", () => {
		const found = check(`Effect.annotateCurrentSpan({ "route": r, owner })`);
		assert.strictEqual(found.length, 2);
		assert.include(found[0], '"route"');
		assert.include(found[1], '"owner"');
	});

	it("reports a member the registry does not have", () => {
		const found = check(`Effect.annotateCurrentSpan(Attr.missing, 1)`);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "Attr.missing");
	});

	it("reports unreadable attribute keys as their own kind", () => {
		const found = check(`Effect.annotateCurrentSpan({ ...base })`);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "unreadable attribute keys");
	});

	it("reports a registry value that does not match the package pattern", () => {
		const bad = readRegistry(
			"github",
			"packages/github/src/internal/telemetry.ts",
			[
				"export const Attr = {",
				'\tok: "effected.github.issue_number",',
				'\twrongPkg: "effected.git.issue_number",',
				'\tupper: "effected.github.IssueNumber",',
				'\tbare: "issue_number",',
				"} as const;",
			].join("\n"),
		);
		const found = violations([], [], new Map(bad === undefined ? [] : [["github", bad] as const]));
		assert.strictEqual(found.length, 3);
		assert.include(found[0], "telemetry.ts:3");
	});

	it("reports a registry value reused by a second member", () => {
		const dup = readRegistry(
			"github",
			"packages/github/src/internal/telemetry.ts",
			[
				"export const Attr = {",
				'\ta: "effected.github.same",',
				'\tb: "effected.github.other",',
				'\tc: "effected.github.same",',
				"} as const;",
			].join("\n"),
		);
		const found = violations([], [], new Map(dup === undefined ? [] : [["github", dup] as const]));
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "telemetry.ts:4");
		assert.include(found[0], "Attr.a");
	});

	it("reports a package that has attribute sites and no registry, once", () => {
		const found = check(`Effect.annotateCurrentSpan({ cwd })\nEffect.annotateCurrentSpan({ other })`, "git");
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "packages/git/src/G.ts:1");
		assert.include(found[0], "no src/internal/telemetry.ts");
	});

	it("needs no registry for a package whose only attribute sites are exempt", () => {
		const exempt = '// span-index-allow: the logger\'s own output field\nEffect.annotateLogs(self, "component", name)';
		assert.deepStrictEqual(check(exempt, "cli-kit"), []);
		const noReason = '// span-index-allow:\nEffect.annotateLogs(self, "component", name)';
		assert.include(check(noReason, "cli-kit").join("\n"), "needs a reason");
	});

	it("needs no registry for a package whose only attribute sites are SEMCONV literals", () => {
		assert.deepStrictEqual(check(`Effect.annotateCurrentSpan("error.type", tag)`, "cli-kit"), []);
		// Control: a key outside the allowlist in the same package still asks for a registry.
		assert.include(
			check(`Effect.annotateCurrentSpan("route", r)`, "cli-kit").join("\n"),
			"no src/internal/telemetry.ts",
		);
	});

	it("needs no registry for a package with no attribute sites", () => {
		assert.deepStrictEqual(check(`Effect.fn("effected.git.X.y")(function* () {})`, "git"), []);
	});
});

describe("render attributes", () => {
	it("adds a table of registry keys sorted by key, byte-deterministic", () => {
		const registry = readRegistry(
			"github",
			"f.ts",
			'export const Attr = { zeta: "effected.github.a_first", alpha: "effected.github.z_last" } as const;',
		);
		const sites = [
			{ pkg: "github", file: "src/A.ts", line: 2, name: "effected.github.A.run", level: "Info", protection: "sealed" },
		] as const;
		const out = render("github", sites, registry);
		assert.include(out, "| Key | Registry member |");
		assert.include(out, "| `effected.github.a_first` | `Attr.zeta` |");
		assert.isBelow(out.indexOf("a_first"), out.indexOf("z_last"));
		assert.strictEqual(out, render("github", sites, registry));
		assert.isFalse(render("github", sites).includes("Registry member"));
	});
});

describe("attribute exemption", () => {
	const registry = readRegistry(
		"github",
		"packages/github/src/internal/telemetry.ts",
		'export const Attr = { owner: "effected.github.owner" } as const;',
	);
	const registries = new Map(registry === undefined ? [] : [["github", registry] as const]);
	const scan = (lines: ReadonlyArray<string>) => scanAttributes("github", "packages/github/src/G.ts", lines.join("\n"));
	const check = (lines: ReadonlyArray<string>) => violations([], scan(lines), registries);

	it("exempts the one site on the next line when a reason is given", () => {
		const lines = ["// span-index-allow: caller-supplied control keys", "Effect.annotateLogs(effect, record(p));"];
		assert.strictEqual(scan(lines)[0]?.exempt, "caller-supplied control keys");
		assert.deepStrictEqual(check(lines), []);
	});

	it("reports an exemption comment with no reason as a violation", () => {
		for (const comment of ["// span-index-allow:", "// span-index-allow:   "]) {
			const found = check([comment, "Effect.annotateLogs(effect, record(p));"]);
			assert.strictEqual(found.length, 1);
			assert.include(found[0], "packages/github/src/G.ts:2");
			assert.include(found[0], "span-index-allow needs a reason");
		}
	});

	it("does not exempt a site two lines below the comment", () => {
		const found = check(["// span-index-allow: reason", "", "Effect.annotateLogs(effect, record(p));"]);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "unreadable attribute keys");
	});

	it("exempts only the site directly below, not a later one", () => {
		const found = check([
			"// span-index-allow: reason",
			"Effect.annotateLogs(effect, record(p));",
			"Effect.annotateLogs(effect, record(q));",
		]);
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "G.ts:3");
	});

	it("renders the exempt sites in the index, sorted and byte-deterministic", () => {
		const attributes = [
			...scanAttributes(
				"github",
				"packages/github/src/B.ts",
				"// span-index-allow: second\nEffect.annotateLogs(e, r(p));",
			),
			...scanAttributes(
				"github",
				"packages/github/src/A.ts",
				"// span-index-allow: first\nEffect.annotateLogs(e, r(p));",
			),
		];
		const sites = [
			{ pkg: "github", file: "src/A.ts", line: 2, name: "effected.github.A.run", level: "Info", protection: "sealed" },
		] as const;
		const out = renderAll(sites, registries, attributes).get("github.md") ?? "";
		assert.include(out, "## Exempt sites");
		assert.include(out, "| File | Key | Reason |");
		assert.isBelow(out.indexOf("A.ts` | `(computed)` | first"), out.indexOf("B.ts` | `(computed)` | second"));
		assert.strictEqual(out, renderAll([...sites], registries, [...attributes].reverse()).get("github.md"));
		assert.isFalse((renderAll(sites, registries).get("github.md") ?? "").includes("Exempt sites"));
	});
});

describe("exempt sites table", () => {
	const exempt = (file: string, text: string) =>
		scanAttributes("github", file, text).filter((site) => site.exempt !== undefined);

	it("shows the key of each site, sorted file then key, so the rows differ", () => {
		const attributes = [
			...exempt("packages/github/src/A.ts", "// span-index-allow: r\nEffect.annotateLogs({ zeta, [Attr.alpha]: 1 });"),
			...exempt("packages/github/src/A.ts", '// span-index-allow: r\nEffect.annotateCurrentSpan("file.path", p);'),
		];
		const out = renderAll([], new Map(), attributes).get("github.md") ?? "";
		const rows = out.split("\n").filter((line) => line.startsWith("| `packages/github/src/A.ts`"));
		assert.deepStrictEqual(rows, [
			"| `packages/github/src/A.ts` | `Attr.alpha` | r |",
			"| `packages/github/src/A.ts` | `file.path` | r |",
			"| `packages/github/src/A.ts` | `zeta` | r |",
		]);
	});

	it("escapes a pipe in a reason so it cannot break the table", () => {
		const attributes = exempt("packages/github/src/A.ts", "// span-index-allow: a | b\nEffect.annotateLogs(e, r(p));");
		const out = renderAll([], new Map(), attributes).get("github.md") ?? "";
		assert.include(out, "| a \\| b |");
	});
});

describe("index files for a package without spans", () => {
	const sites = [] as const;
	const registry = readRegistry("kit", "f.ts", 'export const Attr = { a: "effected.kit.a" } as const;');
	const attributes = scanAttributes(
		"cli-kit",
		"packages/cli-kit/src/L.ts",
		"// span-index-allow: control\nEffect.annotateLogs(e, r(p));",
	);

	it("emits a file for exempt sites alone", () => {
		const out = renderAll(sites, new Map(), attributes).get("cli-kit.md") ?? "";
		assert.include(out, "# Spans in @effected/cli-kit");
		assert.include(out, "## Exempt sites");
	});

	it("emits a file for a registry alone, and none for a package with neither", () => {
		const files = renderAll(sites, new Map(registry === undefined ? [] : [["kit", registry] as const]), []);
		assert.deepStrictEqual([...files.keys()], ["kit.md"]);
		assert.isFalse(renderAll(sites, new Map(), []).size > 0);
	});

	describe("on disk", () => {
		const make = (): string => {
			const root = mkdtempSync(join(tmpdir(), "span-index-"));
			const put = (rel: string, body: string) => {
				mkdirSync(dirname(join(root, rel)), { recursive: true });
				writeFileSync(join(root, rel), body);
			};
			execFileSync("git", ["init", "-q"], { cwd: root });
			put("packages/kit/src/internal/telemetry.ts", 'export const Attr = { a: "effected.kit.a" } as const;\n');
			put("packages/kit/src/L.ts", "// span-index-allow: control\nEffect.annotateLogs(e, r(p));\n");
			execFileSync("git", ["add", "-A"], { cwd: root });
			return root;
		};
		const index = "plugin/skills/effected-packages/references/spans/kit.md";

		it("generate writes the file, check passes, then reports it stale and generate removes it once the package loses everything", () => {
			const root = make();
			try {
				generateRepository(root);
				assert.isTrue(existsSync(join(root, index)));
				assert.deepStrictEqual(checkRepository(root).problems, []);
				rmSync(join(root, "packages/kit/src/L.ts"));
				rmSync(join(root, "packages/kit/src/internal/telemetry.ts"));
				execFileSync("git", ["add", "-A"], { cwd: root });
				assert.isTrue(checkRepository(root).problems.some((p) => p.includes("kit.md: stale")));
				generateRepository(root);
				assert.isFalse(existsSync(join(root, index)));
				assert.deepStrictEqual(checkRepository(root).problems, []);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});

		it("check reports a missing file for a package that gains an exemption", () => {
			const root = make();
			try {
				assert.isTrue(checkRepository(root).problems.some((p) => p.includes("kit.md: missing")));
				assert.strictEqual(
					readFileSync(join(root, "packages/kit/src/L.ts"), "utf8").includes("span-index-allow"),
					true,
				);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		});
	});
});

describe("scanMetrics", () => {
	const file = "packages/s3/src/internal/metrics.ts";

	it("reads a description holding the other quote character, and an escaped one of its own", () => {
		const [site] = scanMetrics(
			"s3",
			"packages/s3/src/internal/metrics.ts",
			`Metric.counter("effected.s3.a.b", { description: "the store's \\"retry\\" count", attributes: { unit: '{it\\'s}' } });`,
		);
		assert.strictEqual(site?.description, `the store's "retry" count`);
		assert.strictEqual(site?.unit, "{it's}");
	});

	it("reads a template description with a bare dollar sign and skips one with a substitution", () => {
		const read = (literal: string) =>
			scanMetrics(
				"s3",
				"packages/s3/src/internal/metrics.ts",
				`Metric.counter("effected.s3.a.b", { description: ${literal} });`,
			)[0]?.description;
		assert.strictEqual(read("`costs $5`"), "costs $5");
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text under test holds a template with a substitution
		assert.isUndefined(read("`costs ${price}`"));
	});

	it("reads the name, kind, unit and description of each constructor", () => {
		const text = [
			'export const requests = Metric.counter("effected.s3.http.requests", {',
			'\tdescription: "Outbound HTTP request attempts",',
			'\tattributes: { unit: "{request}" },',
			"\tincremental: true,",
			"});",
			"export const duration = Metric.histogram(",
			"\t'effected.s3.http.duration',",
			"\t{ description: 'Attempt duration', attributes: { unit: 's' }, boundaries: BOUNDS },",
			");",
			'export const entries = Metric.gauge("effected.s3.cache.entries");',
		].join("\n");
		assert.deepStrictEqual(scanMetrics("s3", file, text), [
			{
				pkg: "s3",
				file,
				line: 1,
				name: "effected.s3.http.requests",
				kind: "counter",
				unit: "{request}",
				description: "Outbound HTTP request attempts",
				binding: "requests",
			},
			{
				pkg: "s3",
				file,
				line: 6,
				name: "effected.s3.http.duration",
				kind: "histogram",
				unit: "s",
				description: "Attempt duration",
				binding: "duration",
			},
			{ pkg: "s3", file, line: 10, name: "effected.s3.cache.entries", kind: "gauge", binding: "entries" },
		]);
	});

	it("reads frequency, summary and timer, and a non-literal name as undefined", () => {
		const text = [
			'Metric.frequency("effected.s3.a")',
			'Metric.summary("effected.s3.b", { maxAge: "1 minute", maxSize: 10, quantiles: [0.5] })',
			'Metric.timer("effected.s3.c")',
			"Metric.counter(name)",
			"Metric.counter(`effected.s3.$" + "{x}`)",
		].join("\n");
		const sites = scanMetrics("s3", file, text);
		assert.deepStrictEqual(
			sites.map((site) => [site.kind, site.name]),
			[
				["frequency", "effected.s3.a"],
				["summary", "effected.s3.b"],
				["timer", "effected.s3.c"],
				["counter", undefined],
				["counter", undefined],
			],
		);
	});

	it("ignores comments, strings, other members and a longer identifier", () => {
		const text = [
			'// Metric.counter("effected.s3.a")',
			"const s = 'Metric.counter(\"effected.s3.b\")';",
			"Metric.update(requests, 1);",
			'Metric.withAttributes(requests, { status_class: "2xx" });',
			'MyMetric.counter("effected.s3.c");',
			"const t: Metric.Counter<number> = x;",
		].join("\n");
		assert.deepStrictEqual(scanMetrics("s3", file, text), []);
	});

	it("does not read a metric's attributes option as span attribute keys", () => {
		const text = 'Metric.counter("effected.s3.a", { attributes: { unit: "{request}" } })';
		assert.deepStrictEqual(scanAttributes("s3", file, text), []);
	});
});

describe("metric violations", () => {
	const metric = (name: string | undefined, pkg = "s3", file = `packages/${pkg}/src/internal/metrics.ts`, line = 1) =>
		({ pkg, file, line, name, kind: "counter" }) as const;
	const check = (...metrics: ReadonlyArray<ReturnType<typeof metric>>) => violations([], [], new Map(), metrics);

	it("accepts a well-formed name in the package's metrics module", () => {
		assert.deepStrictEqual(check(metric("effected.s3.http.requests")), []);
		assert.deepStrictEqual(check(metric("effected.github_actions.cache.lookups", "github-actions")), []);
	});

	it("reports a name outside the package prefix", () => {
		const found = check(metric("effected.git.http.requests"));
		assert.strictEqual(found.length, 1);
		assert.include(found[0], '"effected.s3."');
		assert.include(found[0], "packages/s3/src/internal/metrics.ts:1");
	});

	it("reports a name that breaks the lowercase dotted pattern", () => {
		for (const name of [
			"effected.s3.httpRequests",
			"effected.s3",
			"effected.s3.http-requests",
			"effected.s3.http..x",
		]) {
			const found = check(metric(name));
			assert.isTrue(
				found.some((line) => line.includes("must match")),
				name,
			);
		}
	});

	it("reports a non-literal name", () => {
		const found = check(metric(undefined));
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "non-literal metric name");
	});

	it("reports a duplicate name, across packages too, naming both files", () => {
		const found = check(
			metric("effected.s3.http.requests", "s3", undefined, 1),
			metric("effected.s3.http.requests", "npm", undefined, 9),
		);
		const duplicates = found.filter((line) => line.includes("duplicate metric name"));
		assert.strictEqual(duplicates.length, 1);
		assert.include(duplicates[0], "packages/s3/src/internal/metrics.ts:1");
		assert.include(duplicates[0], "packages/npm/src/internal/metrics.ts:9");
	});

	it("reports an instrument declared outside src/internal/metrics.ts", () => {
		const found = check(metric("effected.s3.http.requests", "s3", "packages/s3/src/S3Client.ts", 12));
		assert.strictEqual(found.length, 1);
		assert.include(found[0], "packages/s3/src/S3Client.ts:12");
		assert.include(found[0], "src/internal/metrics.ts");
	});
});

describe("render metrics", () => {
	const metrics = [
		{
			pkg: "s3",
			file: "packages/s3/src/internal/metrics.ts",
			line: 9,
			name: "effected.s3.http.retries",
			kind: "counter",
			unit: "{retry}",
			description: "Retries | performed",
		},
		{
			pkg: "s3",
			file: "packages/s3/src/internal/metrics.ts",
			line: 3,
			name: "effected.s3.http.duration",
			kind: "histogram",
			unit: "s",
		},
	] as const;

	it("escapes a pipe in the unit cell", () => {
		const out = renderAll(
			[],
			new Map(),
			[],
			[
				{
					pkg: "s3",
					file: "packages/s3/src/internal/metrics.ts",
					line: 1,
					name: "effected.s3.a.b",
					kind: "counter",
					unit: "a|b",
				},
			],
		);
		const text = [...out.values()].join("\n");
		assert.include(text, "a\\|b");
	});

	it("adds a sorted Metrics table, byte-deterministic, with pipes escaped", () => {
		const out = render("s3", [], undefined, [], metrics);
		assert.include(out, "## Metrics");
		assert.include(out, "| Name | Kind | Unit | Description | File |");
		assert.include(out, "| `effected.s3.http.duration` | histogram | `s` |  | `packages/s3/src/internal/metrics.ts` |");
		assert.include(out, "Retries \\| performed");
		assert.isBelow(out.indexOf("http.duration"), out.indexOf("http.retries"));
		assert.strictEqual(out, render("s3", [], undefined, [], [...metrics].reverse()));
		assert.isFalse(render("s3", []).includes("## Metrics"));
	});

	it("emits an index file for a package with metrics and no spans", () => {
		const files = renderAll([], new Map(), [], metrics);
		assert.deepStrictEqual([...files.keys()], ["s3.md"]);
		assert.include(files.get("s3.md"), "This package declares no tracing spans.");
		assert.include(files.get("s3.md"), "## Metrics");
	});
});

describe("scanSpans call shapes (#1574)", () => {
	const levels = (text: string) => scanSpans("a", "src/A.ts", text).map((site) => [site.name, site.level]);

	it("reads the level only from the options' own level property", () => {
		assert.deepStrictEqual(levels(`Effect.fn("effected.a.A.b", { attributes: { level: "Debug" } })`), [
			["effected.a.A.b", "Info"],
		]);
		assert.deepStrictEqual(levels(`Effect.fn("effected.a.A.b", { attributes: { x: 1 }, "level": "Trace" })`), [
			["effected.a.A.b", "Trace"],
		]);
		assert.deepStrictEqual(levels(`Effect.fn("effected.a.A.b", { levels: "Debug" })`), [["effected.a.A.b", "Info"]]);
	});

	it("does not read a level out of useSpan's evaluate function", () => {
		assert.deepStrictEqual(
			levels(`Effect.useSpan("effected.a.A.b", (span) => Effect.fn("x", { level: "Debug" }))`).slice(0, 1),
			[["effected.a.A.b", "Info"]],
		);
		assert.deepStrictEqual(levels(`Effect.useSpan("effected.a.A.b", { level: "Debug" }, (span) => work)`), [
			["effected.a.A.b", "Debug"],
		]);
	});

	it("answers an undefined level for a non-literal level or options it cannot read, and reports it", () => {
		const text = [
			`Effect.fn("effected.a.A.b", { level })`,
			`Effect.fn("effected.a.A.c", { level: LEVEL })`,
			`Effect.fn("effected.a.A.d", options)`,
			`Effect.fn("effected.a.A.e", { ...base, level: "Debug" })`,
		].join("\n");
		const sites = scanSpans("a", "packages/a/src/A.ts", text);
		assert.deepStrictEqual(
			sites.map((site) => site.level),
			[undefined, undefined, undefined, undefined],
		);
		const found = violations(sites);
		assert.strictEqual(found.filter((line) => line.includes("non-literal level")).length, 4);
	});

	it("reads a generic call", () => {
		const text = [
			`Effect.fn<Args>("effected.a.A.b")(function* () {})`,
			`x.pipe(Effect.withSpan<[string, Map<string, () => number>]>("effected.a.A.c", { level: "Debug" }))`,
		].join("\n");
		assert.deepStrictEqual(levels(text), [
			["effected.a.A.b", "Info"],
			["effected.a.A.c", "Debug"],
		]);
	});

	it("reads the data-first withSpan and withSpanScoped name and options", () => {
		const text = [
			`Effect.withSpan(effect, "effected.a.A.b")`,
			`Effect.withSpan(effect, "effected.a.A.c", { level: "Debug" })`,
			`Effect.withSpanScoped(work(), "effected.a.A.d", { level: "Trace" })`,
			`Effect.withSpan("effected.a.A.e", { level: "Debug" }, { captureStackTrace: false })`,
		].join("\n");
		assert.deepStrictEqual(levels(text), [
			["effected.a.A.b", "Info"],
			["effected.a.A.c", "Debug"],
			["effected.a.A.d", "Trace"],
			["effected.a.A.e", "Debug"],
		]);
	});

	it("rejects a template literal name even without a substitution", () => {
		const sites = scanSpans("a", "src/A.ts", "Effect.fn(`effected.a.A.b`)");
		assert.strictEqual(sites[0]?.name, undefined);
		assert.isTrue(violations(sites).some((line) => line.includes("quoted string literal")));
	});

	it("follows the name a file imports Effect under", () => {
		const text = [
			`import { Effect as Eff } from "effect";`,
			`import * as Fx from "effect/Effect";`,
			`Eff.fn("effected.a.A.b")(function* () {});`,
			`Fx.withSpan(effect, "effected.a.A.c");`,
		].join("\n");
		assert.deepStrictEqual(
			scanSpans("a", "src/A.ts", text).map((site) => site.name),
			["effected.a.A.b", "effected.a.A.c"],
		);
		assert.deepStrictEqual([...moduleNames(text, "Effect").namespaces].sort(), ["Eff", "Effect", "Fx"]);
	});
});

describe("scanAttributes call shapes (#1574)", () => {
	const keys = (text: string) => scanAttributes("github", "src/G.ts", text).map((site) => site.key);

	it("reads useSpan's options only when it has three arguments", () => {
		assert.deepStrictEqual(keys(`Effect.useSpan("effected.github.A.b", (span) => work(span))`), []);
		assert.deepStrictEqual(
			keys(`Effect.useSpan("effected.github.A.b", { attributes: { [Attr.a]: 1 } }, (span) => work(span))`),
			[{ kind: "member", member: "a" }],
		);
	});

	it("reads a data-first withSpan's attributes", () => {
		assert.deepStrictEqual(keys(`Effect.withSpan(effect, "effected.github.A.b", { attributes: { [Attr.a]: 1 } })`), [
			{ kind: "member", member: "a" },
		]);
	});

	it("reads annotateLogs by arity and reports two expressions it cannot tell apart", () => {
		assert.deepStrictEqual(keys("Effect.annotateLogs(Attr.a, value)"), [{ kind: "member", member: "a" }]);
		assert.deepStrictEqual(keys(`Effect.annotateLogs(self, "file.path", p)`), [
			{ kind: "literal", value: "file.path" },
		]);
		assert.deepStrictEqual(keys(`Effect.annotateLogs(keyVariable, "a value")`), [{ kind: "unreadable" }]);
		assert.deepStrictEqual(keys("Effect.annotateSpans(self, { [Attr.b]: 1 })"), [{ kind: "member", member: "b" }]);
	});

	it("reads a generic annotate call and rejects a template key", () => {
		assert.deepStrictEqual(keys("Effect.annotateCurrentSpan<string>(Attr.a, 1)"), [{ kind: "member", member: "a" }]);
		assert.deepStrictEqual(keys("Effect.annotateCurrentSpan(`file.path`, 1)"), [{ kind: "unreadable" }]);
	});
});

describe("scanAttrShadows", () => {
	const file = "packages/github/src/G.ts";

	it("reports a local declaration and an import that bind Attr", () => {
		const text = [
			`import { Attr } from "./other.js";`,
			`import { Keys as Attr } from "./internal/telemetry.js";`,
			`import * as Attr from "./attr.js";`,
			"const Attr = { owner: 'x' } as const;",
			"function Attr() {}",
		].join("\n");
		const found = scanAttrShadows("github", file, text);
		assert.strictEqual(found.length, 5);
		assert.include(found[0], "packages/github/src/G.ts:");
		assert.include(found.join("\n"), "shadows the @effected/github Attr registry");
	});

	it("accepts the registry import, a type, a member, a comment and the registry file itself", () => {
		const text = [
			`import { Attr } from "./internal/telemetry.js";`,
			`import { Attr as A2 } from "../internal/telemetry.js";`,
			"type Attr = string;",
			"// const Attr = {};",
			"const s = 'const Attr = 1';",
			"x.Attr = 1;",
		].join("\n");
		assert.deepStrictEqual(scanAttrShadows("github", file, text), []);
		assert.deepStrictEqual(
			scanAttrShadows("github", "packages/github/src/internal/telemetry.ts", "export const Attr = {} as const;"),
			[],
		);
	});
});

describe("scanMetrics escapes and aliases (#1574)", () => {
	const file = "packages/s3/src/internal/metrics.ts";

	it("cooks escapes in a description, and the index flattens a line break", () => {
		const [site] = scanMetrics(
			"s3",
			file,
			`Metric.counter("effected.s3.a.b", { description: "one\\ntwo \\u0041\\t\\\\" });`,
		);
		assert.strictEqual(site?.description, "one\ntwo A\t\\");
		const out = render("s3", [], undefined, [], site === undefined ? [] : [site]);
		assert.include(out, "| one two A\t\\ |");
	});

	it("rejects a template literal metric name", () => {
		const sites = scanMetrics("s3", file, "Metric.counter(`effected.s3.a.b`)");
		assert.strictEqual(sites[0]?.name, undefined);
	});

	it("reads an instrument declared through a namespace alias, a named import or a destructured constructor", () => {
		const text = [
			`import * as M from "effect/Metric";`,
			`import { Metric as Mx } from "effect";`,
			`import { counter, histogram as hist } from "effect/Metric";`,
			`const { gauge, timer: t } = Metric;`,
			`export const a = M.counter("effected.s3.a");`,
			`export const b = Mx.frequency("effected.s3.b");`,
			`export const c = counter("effected.s3.c");`,
			`export const d = hist("effected.s3.d", { boundaries: [1] });`,
			`export const e = gauge("effected.s3.e");`,
			`export const f = t("effected.s3.f");`,
			`const other = notMetric.counter("effected.s3.g");`,
		].join("\n");
		assert.deepStrictEqual(
			scanMetrics("s3", file, text).map((site) => [site.kind, site.name, site.binding]),
			[
				["counter", "effected.s3.a", "a"],
				["frequency", "effected.s3.b", "b"],
				["counter", "effected.s3.c", "c"],
				["histogram", "effected.s3.d", "d"],
				["gauge", "effected.s3.e", "e"],
				["timer", "effected.s3.f", "f"],
			],
		);
	});
});

describe("scanMetricTags", () => {
	const file = "packages/s3/src/internal/metrics.ts";
	const tags = (text: string) =>
		scanMetricTags("s3", file, text).map((site) => ({
			target: site.target,
			key: site.key,
			values: site.values,
			unreadable: site.unreadable,
		}));
	const binding = (name: string) => ({ kind: "binding", binding: name }) as const;

	it("reads a computed Tag member, a literal key, a shorthand key, a satisfies value and a ternary", () => {
		const text = [
			`const Tag = { exitClass: "exit_class", hit: "hit" } as const;`,
			`type ExitClass = "zero" | "nonzero";`,
			'export const spawns = Metric.counter("effected.s3.spawn.count");',
			`Metric.withAttributes(spawns, { [Tag.exitClass]: "zero" satisfies ExitClass, "kind": k ? "a" : 'b' });`,
			"const outcome = 'ok';",
			'Metric.withAttributes(spawns, { outcome, [Tag.hit]: hit ? "true" : "false" });',
		].join("\n");
		assert.deepStrictEqual(tags(text), [
			{ target: binding("spawns"), key: "exit_class", values: ["zero"], unreadable: [] },
			{ target: binding("spawns"), key: "kind", values: ["a", "b"], unreadable: [] },
			{ target: binding("spawns"), key: "outcome", values: ["ok"], unreadable: [] },
			{ target: binding("spawns"), key: "hit", values: ["true", "false"], unreadable: [] },
		]);
	});

	it("reads an annotated declaration through a type alias, an inline union parameter and Option behind .value", () => {
		const text = [
			`const Tag = { status: "status_class", severity: "severity", outcome: "outcome" } as const;`,
			"export type StatusClass =",
			`\t| "2xx"`,
			`\t| "error";`,
			'export type Outcome = StatusClass | "other";',
			"const observe = () => {",
			`\tconst statusTag: StatusClass = compute();`,
			"\tconst outcome: Option.Option<Outcome> = read();",
			"\treturn Metric.withAttributes(requests, { [Tag.status]: statusTag, [Tag.outcome]: outcome.value });",
			"};",
			`const count = (severity: "error" | "warning", n: number): Effect.Effect<void> =>`,
			"\tMetric.update(Metric.withAttributes(issues, { [Tag.severity]: severity }), n);",
		].join("\n");
		assert.deepStrictEqual(
			tags(text).map((site) => [site.key, site.values, site.unreadable]),
			[
				["status_class", ["2xx", "error"], []],
				["outcome", ["2xx", "error", "other"], []],
				["severity", ["error", "warning"], []],
			],
		);
	});

	it("reads a local function's returns through a literal Set guard, and a flatMap callback's effect type", () => {
		const text = [
			`const Tag = { method: "http.request.method", exitClass: "exit_class" } as const;`,
			`const METHODS: ReadonlySet<string> = new Set(["GET", "POST"]);`,
			"export const methodTag = (method: string): string => {",
			"\tconst upper = method.toUpperCase();",
			`\treturn METHODS.has(upper) ? upper : "_OTHER";`,
			"};",
			`type ExitClass = "zero" | "signal";`,
			"const run = () => {",
			"\tconst methodValue = methodTag(m);",
			"\tconst classify: Effect.Effect<Option.Option<ExitClass>> = Effect.succeed(Option.none());",
			"\treturn Effect.flatMap(classify, (exitClass) =>",
			"\t\tMetric.update(Metric.withAttributes(requests, { [Tag.method]: methodValue, [Tag.exitClass]: exitClass.value }), 1),",
			"\t);",
			"};",
		].join("\n");
		assert.deepStrictEqual(
			tags(text).map((site) => [site.key, site.values, site.unreadable]),
			[
				["http.request.method", ["GET", "POST", "_OTHER"], []],
				["exit_class", ["zero", "signal"], []],
			],
		);
	});

	it("keeps what it cannot read as source text, never a guess", () => {
		const text = [
			`const Tag = { outcome: "outcome" } as const;`,
			`type Outcome = "valid" | Failure["reason"];`,
			"const o: Outcome = f();",
			"Metric.withAttributes(verify, { [Tag.outcome]: o, [dynamic]: 1, ...rest, other: String(x) });",
			"Metric.withAttributes(verify, attrs);",
			'pipe(counter, Metric.withAttributes({ hit: "true" }));',
			'Metric.withAttributes(instruments[0], { hit: "true" });',
		].join("\n");
		assert.deepStrictEqual(tags(text), [
			{ target: binding("verify"), key: "outcome", values: ["valid"], unreadable: [`Failure["reason"]`] },
			{ target: binding("verify"), key: undefined, values: [], unreadable: [] },
			{ target: binding("verify"), key: undefined, values: [], unreadable: [] },
			{ target: binding("verify"), key: "other", values: [], unreadable: ["String(x)"] },
			{ target: binding("verify"), key: undefined, values: [], unreadable: [] },
			{
				target: { kind: "unreadable", text: "(data-last withAttributes)" },
				key: "hit",
				values: ["true"],
				unreadable: [],
			},
			{ target: { kind: "unreadable", text: "instruments[0]" }, key: "hit", values: ["true"], unreadable: [] },
		]);
	});

	it("reads a constructor's static attributes other than unit as constant tags", () => {
		const text = `export const a = Metric.counter("effected.s3.a.b", { attributes: { unit: "{x}", "region_class": "primary" } });`;
		assert.deepStrictEqual(tags(text), [
			{ target: { kind: "name", name: "effected.s3.a.b" }, key: "region_class", values: ["primary"], unreadable: [] },
		]);
	});

	it("renders one row per instrument and key, untagged instruments as (none), byte-deterministic", () => {
		const text = [
			`const Tag = { method: "http.request.method", status: "status_class" } as const;`,
			`export const requests = Metric.counter("effected.s3.http.requests");`,
			`export const duration = Metric.histogram("effected.s3.http.duration");`,
			`Metric.withAttributes(requests, { [Tag.status]: s ? "2xx" : "error", [Tag.method]: "GET" });`,
			`Metric.withAttributes(requests, { [Tag.method]: "POST" });`,
			"Metric.withAttributes(ghost, { [Tag.method]: x });",
		].join("\n");
		const metrics = scanMetrics("s3", file, text);
		const sites = scanMetricTags("s3", file, text);
		const out = render("s3", [], undefined, [], metrics, sites);
		const rows = out.split("\n").filter((line) => line.startsWith("| `effected") || line.startsWith("| (not"));
		assert.deepStrictEqual(rows.slice(-4), [
			"| `effected.s3.http.duration` | (none) | |",
			"| `effected.s3.http.requests` | `http.request.method` | `GET`, `POST` |",
			"| `effected.s3.http.requests` | `status_class` | `2xx`, `error` |",
			"| (not read statically: ghost) in `packages/s3/src/internal/metrics.ts` | `http.request.method` | not read statically: `x` |",
		]);
		assert.include(out, "## Metric tags");
		assert.strictEqual(out, render("s3", [], undefined, [], [...metrics].reverse(), [...sites].reverse()));
	});
});

describe("shared instrument families", () => {
	// A recording module shared across packages (`@effected/http`'s `HttpMetrics`) writes its tag sites against a member
	// of the family it is handed; each package declares the family over its own instruments in its own metrics.ts.
	const home = "packages/http/src/HttpMetrics.ts";
	const recorder = [
		"export interface Instruments { readonly requests: Metric.Counter<number>; readonly retries?: unknown }",
		`const Tag = { method: "http.request.method", statusClass: "status_class" } as const;`,
		`type Method = "GET" | "_OTHER";`,
		"const method: Method = pick();",
		"Metric.withAttributes(instruments.requests, { [Tag.method]: method, [Tag.statusClass]: cls });",
		"Metric.withAttributes(instruments.retries, { [Tag.method]: method });",
	].join("\n");
	const consumerFile = "packages/s3/src/internal/metrics.ts";
	const family = "HttpMetrics.Instruments";
	const lookup = `${home}#Instruments`;
	const interfaces = new Map([[lookup, home]]);
	const consumer = [
		'import type * as HttpMetrics from "@effected/http/HttpMetrics";',
		'export const httpRequests = Metric.counter("effected.s3.http.requests");',
		'export const httpRetries = Metric.counter("effected.s3.http.retries");',
		"// export const commented = { requests: httpRequests } satisfies HttpMetrics.Instruments;",
		"export const outbound = { requests: httpRequests, retries: httpRetries } satisfies HttpMetrics.Instruments;",
	].join("\n");

	it("reads a member instrument as its own target kind", () => {
		const [site] = scanMetricTags("http", home, recorder);
		assert.deepStrictEqual(site?.target, { kind: "member", object: "instruments", member: "requests" });
	});

	it("reads a family declared with satisfies or an annotation, only in metrics.ts, never in a comment", () => {
		assert.deepStrictEqual(scanMetricFamilies("s3", consumerFile, consumer), [
			{
				pkg: "s3",
				file: consumerFile,
				line: 5,
				type: family,
				lookup,
				members: [
					{ role: "requests", binding: "httpRequests" },
					{ role: "retries", binding: "httpRetries" },
				],
			},
		]);
		const annotated = [
			'import type * as HttpMetrics from "@effected/http/HttpMetrics";',
			"export const outbound: HttpMetrics.Instruments = { requests: httpRequests, duration };",
		].join("\n");
		assert.deepStrictEqual(scanMetricFamilies("s3", consumerFile, annotated)[0]?.members, [
			{ role: "requests", binding: "httpRequests" },
			{ role: "duration", binding: "duration" },
		]);
		assert.deepStrictEqual(scanMetricFamilies("s3", "packages/s3/src/S3Client.ts", consumer), []);
	});

	it("reads a family whose type is a member of a kit module's namespace, and resolves it to that module", () => {
		const declared = [
			'import type * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";',
			"export const spawns = { count: spawnCount } satisfies SpawnMetrics.Instruments;",
		].join("\n");
		const metricsFile = "packages/git/src/internal/metrics.ts";
		const module = "packages/telemetry/src/SpawnMetrics.ts";
		const [family] = scanMetricFamilies("git", metricsFile, declared);
		assert.strictEqual(family?.type, "SpawnMetrics.Instruments");
		assert.strictEqual(family?.lookup, `${module}#Instruments`);
		const annotated = declared.replace(
			"spawns = { count: spawnCount } satisfies SpawnMetrics.Instruments;",
			"spawns: SpawnMetrics.Instruments = { count: spawnCount };",
		);
		assert.strictEqual(scanMetricFamilies("git", metricsFile, annotated)[0]?.lookup, `${module}#Instruments`);
		// A namespace no kit module subpath is imported under names no module.
		const unknown = scanMetricFamilies("git", metricsFile, declared.replace("@effected/telemetry/SpawnMetrics", "x"));
		assert.strictEqual(unknown[0]?.type, "SpawnMetrics.Instruments");
		assert.isUndefined(unknown[0]?.lookup);
	});

	it("reports the tags of a namespaced family on the instrument handed it, in the repository check", () => {
		const root = repository({
			"packages/git/src/internal/metrics.ts": [
				'import type * as SpawnMetrics from "@effected/telemetry/SpawnMetrics";',
				'export const spawnCount = Metric.counter("effected.git.spawn.count");',
				"export const spawns = { count: spawnCount } satisfies SpawnMetrics.Instruments;",
			].join("\n"),
			"packages/telemetry/src/SpawnMetrics.ts": [
				"export interface Instruments { readonly count: Metric.Counter<number> }",
				'Metric.withAttributes(instruments.count, { exit_class: "zero" });',
			].join("\n"),
		});
		try {
			const { tags, problems } = checkRepository(root);
			assert.deepStrictEqual(
				problems.filter((problem) => problem.includes("family")),
				[],
			);
			assert.isTrue(
				tags.some((tag) => tag.pkg === "git" && tag.target.kind === "binding" && tag.target.binding === "spawnCount"),
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("refuses a family type written bare, which two kit modules export under one name", () => {
		const root = repository({
			"packages/git/src/internal/metrics.ts": [
				'import type { Instruments } from "@effected/telemetry/SpawnMetrics";',
				'export const spawnCount = Metric.counter("effected.git.spawn.count");',
				"export const spawns = { count: spawnCount } satisfies Instruments;",
			].join("\n"),
			"packages/http/src/HttpMetrics.ts": "export interface Instruments { readonly requests: Metric.Counter<number> }",
			"packages/telemetry/src/SpawnMetrics.ts": [
				"export interface Instruments { readonly count: Metric.Counter<number> }",
				'Metric.withAttributes(instruments.count, { exit_class: "zero" });',
			].join("\n"),
		});
		try {
			assert.deepStrictEqual(
				checkRepository(root).problems.filter((problem) => problem.includes("family")),
				[
					"packages/git/src/internal/metrics.ts:3: instrument family type Instruments is not written through a namespace import of its kit module's subpath",
				],
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("reads the interfaces a file exports", () => {
		assert.deepStrictEqual(scanExportedInterfaces(`${recorder}\n// export interface Commented {}`), ["Instruments"]);
	});

	it("copies each role's tags onto the instrument handed it and marks the originals shared", () => {
		const metrics = scanMetrics("s3", consumerFile, consumer);
		const tags = scanMetricTags("http", home, recorder);
		const families = scanMetricFamilies("s3", consumerFile, consumer);
		const { tags: resolved, problems } = resolveFamilies(metrics, tags, families, interfaces);
		assert.deepStrictEqual(problems, []);
		const view = resolved.map((site) => ({ pkg: site.pkg, target: site.target, key: site.key, values: site.values }));
		assert.deepStrictEqual(view, [
			{
				pkg: "http",
				target: { kind: "role", type: family, role: "requests" },
				key: "http.request.method",
				values: ["GET", "_OTHER"],
			},
			{
				pkg: "http",
				target: { kind: "role", type: family, role: "requests" },
				key: "status_class",
				values: [],
			},
			{
				pkg: "http",
				target: { kind: "role", type: family, role: "retries" },
				key: "http.request.method",
				values: ["GET", "_OTHER"],
			},
			{
				pkg: "s3",
				target: { kind: "binding", binding: "httpRequests" },
				key: "http.request.method",
				values: ["GET", "_OTHER"],
			},
			{ pkg: "s3", target: { kind: "binding", binding: "httpRequests" }, key: "status_class", values: [] },
			{
				pkg: "s3",
				target: { kind: "binding", binding: "httpRetries" },
				key: "http.request.method",
				values: ["GET", "_OTHER"],
			},
		]);
		const index = renderAll([], new Map(), [], metrics, resolved).get("s3.md") ?? "";
		assert.include(index, "| `effected.s3.http.retries` | `http.request.method` | `GET`, `_OTHER` |");
		const shared = renderAll([], new Map(), [], [], resolved).get("http.md") ?? "";
		assert.include(shared, "(shared: HttpMetrics.Instruments.retries, recorded on each instrument a family hands it)");
	});

	it("reports a family whose type no file exports, a role no site records, and a member that is no instrument", () => {
		const metrics = scanMetrics("s3", consumerFile, consumer);
		const tags = scanMetricTags("http", home, recorder);
		const unknownType = resolveFamilies(
			metrics,
			tags,
			[{ pkg: "s3", file: consumerFile, line: 5, type: "HttpMetrics.Nope", lookup: `${home}#Nope`, members: [] }],
			interfaces,
		);
		assert.deepStrictEqual(unknownType.problems, [
			`${consumerFile}:5: instrument family type HttpMetrics.Nope is exported by no packages/*/src file`,
		]);
		const bad = resolveFamilies(
			metrics,
			tags,
			[
				{
					pkg: "s3",
					file: consumerFile,
					line: 5,
					type: family,
					lookup,
					members: [
						{ role: "duration", binding: "httpRequests" },
						{ role: "requests", binding: "notAnInstrument" },
					],
				},
			],
			interfaces,
		);
		assert.deepStrictEqual(bad.problems, [
			`${consumerFile}:5: family member duration has no Metric.withAttributes(<instruments>.duration, ...) site in ${home}`,
			`${consumerFile}:5: family member requests: notAnInstrument is not an instrument declared in ${consumerFile}`,
		]);
	});

	it("accepts a family member the recording module updates with no tag, and only in that module", () => {
		const metrics = scanMetrics("s3", consumerFile, consumer);
		const tags = scanMetricTags("http", home, recorder);
		const handed = {
			pkg: "s3",
			file: consumerFile,
			line: 5,
			type: family,
			lookup,
			members: [{ role: "duration", binding: "httpRequests" }],
		};
		const update = "yield* Metric.update(instruments.duration, seconds);";
		assert.deepStrictEqual(scanUntaggedUpdates(home, update), [`${home}#duration`]);
		assert.deepStrictEqual(scanUntaggedUpdates(home, `// ${update}`), [], "a comment is no update");
		assert.deepStrictEqual(
			scanUntaggedUpdates(home, "Metric.update(Metric.withAttributes(instruments.duration, {}), 1)"),
			[],
			"a tagged update is a tag site, not an untagged one",
		);
		const accepted = resolveFamilies(metrics, tags, [handed], interfaces, new Set(scanUntaggedUpdates(home, update)));
		assert.deepStrictEqual(accepted.problems, []);
		// The same update in another file does not vouch for the recording module.
		const elsewhere = resolveFamilies(
			metrics,
			tags,
			[handed],
			interfaces,
			new Set(scanUntaggedUpdates(consumerFile, update)),
		);
		assert.lengthOf(elsewhere.problems, 1);
	});
});

describe("exempt sites deduplicated (#1574)", () => {
	it("lists one row for two sites in one file with the same key and reason", () => {
		const attributes = scanAttributes(
			"github",
			"packages/github/src/A.ts",
			[
				"// span-index-allow: shared key",
				`Effect.annotateLogs({ migration_id: a });`,
				"// span-index-allow: shared key",
				`Effect.annotateLogs({ migration_id: b });`,
			].join("\n"),
		);
		const out = renderAll([], new Map(), attributes).get("github.md") ?? "";
		assert.strictEqual(out.split("\n").filter((line) => line.includes("`migration_id`")).length, 1);
	});
});

/** A temporary git repository holding `files`, for the whole-repository and CLI tests. */
const repository = (files: Readonly<Record<string, string>>): string => {
	const root = mkdtempSync(join(tmpdir(), "span-index-"));
	for (const [rel, body] of Object.entries(files)) {
		mkdirSync(dirname(join(root, rel)), { recursive: true });
		writeFileSync(join(root, rel), body);
	}
	execFileSync("git", ["init", "-q"], { cwd: root });
	execFileSync("git", ["add", "-A"], { cwd: root });
	return root;
};

describe("the files the scan reads", () => {
	it("are the tracked and the untracked source files, never an ignored one or a tracked one deleted from disk", () => {
		const root = repository({
			".gitignore": "packages/kit/src/ignored.ts\n",
			"packages/kit/src/tracked.ts": "",
			"packages/kit/src/deleted.ts": "",
		});
		try {
			writeFileSync(join(root, "packages/kit/src/untracked.ts"), "");
			writeFileSync(join(root, "packages/kit/src/ignored.ts"), "");
			rmSync(join(root, "packages/kit/src/deleted.ts"));
			assert.deepStrictEqual([...sourceFiles(root)].sort(), [
				"packages/kit/src/tracked.ts",
				"packages/kit/src/untracked.ts",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("include a new file not yet added, so check reports the index entry its exemption needs", () => {
		const root = repository({ "packages/kit/src/tracked.ts": "" });
		try {
			assert.deepStrictEqual(checkRepository(root).problems, []);
			writeFileSync(
				join(root, "packages/kit/src/New.ts"),
				"// span-index-allow: control\nEffect.annotateLogs(e, r(p));\n",
			);
			assert.isTrue(checkRepository(root).problems.some((p) => p.includes("kit.md: missing")));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("a metric name declared in two packages", () => {
	it("is a duplicate in the repository check, naming both files", () => {
		const root = repository({
			"packages/s3/src/internal/metrics.ts": `export const a = Metric.counter("effected.s3.http.requests");\n`,
			"packages/npm/src/internal/metrics.ts": `\nexport const b = Metric.counter("effected.s3.http.requests");\n`,
		});
		try {
			const duplicates = checkRepository(root).problems.filter((p) => p.includes("duplicate metric name"));
			assert.strictEqual(duplicates.length, 1);
			assert.include(duplicates[0], "packages/npm/src/internal/metrics.ts:2");
			assert.include(duplicates[0], "packages/s3/src/internal/metrics.ts:1");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("the span-index CLI", () => {
	const ROOT = fileURLToPath(new URL("../", import.meta.url));
	const run = (...args: ReadonlyArray<string>): { status: number; stdout: string; stderr: string } => {
		try {
			const stdout = execFileSync(process.execPath, ["--import", "tsx", "lib/scripts/span-index.ts", ...args], {
				cwd: ROOT,
				encoding: "utf8",
				stdio: ["ignore", "pipe", "pipe"],
			});
			return { status: 0, stdout, stderr: "" };
		} catch (error) {
			const failed = error as { status: number; stdout: string; stderr: string };
			return { status: failed.status, stdout: failed.stdout, stderr: failed.stderr };
		}
	};

	it("check exits 1 listing each problem, generate repairs the index, then check exits 0", () => {
		const root = repository({
			"packages/kit/src/K.ts": `import * as SpanSeal from "@effected/telemetry/SpanSeal";\nexport const f = Effect.fn("effected.kit.K.f")(function* () {}, SpanSeal.seal);\n`,
		});
		try {
			const before = run("check", "--root", root);
			assert.strictEqual(before.status, 1);
			assert.include(before.stderr, "kit.md: missing; run pnpm spans:generate");
			assert.include(before.stderr, "1 span problem(s) across 1 sites");
			const generated = run("generate", "--root", root);
			assert.strictEqual(generated.status, 0);
			assert.include(generated.stdout, "wrote 1 span index files for 1 sites");
			const after = run("check", "--root", root);
			assert.strictEqual(after.status, 0);
			assert.include(after.stdout, "1 spans, no violations, index up to date");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("check exits 1 on a naming violation", () => {
		const root = repository({ "packages/kit/src/K.ts": `export const f = Effect.fn("Kit.f")(function* () {});\n` });
		try {
			const result = run("check", "--root", root);
			assert.strictEqual(result.status, 1);
			assert.include(result.stderr, 'packages/kit/src/K.ts:1: "Kit.f" must start with "effected.kit."');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("exits 64 with the usage for an unknown command, a missing root or an extra argument", () => {
		for (const args of [["lint"], [], ["check", "--root"], ["check", "extra"]]) {
			const result = run(...args);
			assert.strictEqual(result.status, 64, args.join(" "));
			assert.include(result.stderr, "usage: span-index.ts generate | check [--root <dir>]");
		}
	});
});

describe("the repository", () => {
	// One scan of every package's source, about three seconds on an idle machine, shared by both tests. Scanned once
	// per test, each ran into the default five-second timeout under a loaded full run (#1595).
	let scanned: ReturnType<typeof checkRepository> | undefined;
	beforeAll(() => {
		scanned = checkRepository(fileURLToPath(new URL("../", import.meta.url)));
	}, 60_000);
	const repository = (): ReturnType<typeof checkRepository> => {
		assert.isDefined(scanned, "the repository scan ran");
		return scanned as ReturnType<typeof checkRepository>;
	};

	it("has no span problems and a committed index that matches", () => {
		const { sites, problems } = repository();
		assert.isAbove(sites.length, 500, "the scan found the kit's spans");
		assert.deepStrictEqual(problems, []);
	});

	it("has a registry for github that its index lists", () => {
		const { registries } = repository();
		assert.isAbove(registries.get("github")?.entries.length ?? 0, 5);
	});
});
