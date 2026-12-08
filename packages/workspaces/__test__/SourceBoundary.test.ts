// biome-ignore-all lint/suspicious/noTemplateCurlyInString: these strings are source text under test
import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import type { BoundaryRule, OffenceRule } from "../src/testing.js";
import { BoundaryRuleError, SourceBoundary } from "../src/testing.js";

const lines = (text: string, rule: BoundaryRule): ReadonlyArray<number> =>
	SourceBoundary.check("fixture.ts", text, [rule]).map((offence) => offence.line);

describe("SourceBoundary.stripComments", () => {
	it("blanks line and block comments to spaces, keeping the length and every line break", () => {
		const text = "const a = 1; // process\n/* process\n */ const b = 2;";
		const out = SourceBoundary.stripComments(text);
		assert.strictEqual(out.length, text.length);
		assert.notInclude(out, "process");
		assert.strictEqual(out.split("\n").length, 3);
		assert.include(out, "const b = 2;");
	});

	it("leaves comment markers inside strings, templates and regex literals alone", () => {
		const text = 'const u = "http://x/*y*/"; const t = `//z`; const r = /\\/\\*/;';
		assert.strictEqual(SourceBoundary.stripComments(text), text);
	});
});

describe("SourceBoundary.referencesProcess", () => {
	const reads = [
		["destructuring", "const { env } = process;"],
		["bracket access", 'const env = process["env"];'],
		["a member of globalThis", "const cwd = globalThis.process?.cwd();"],
		["a template substitution", "const where = `cwd: ${process.cwd()}`;"],
		["a nested template substitution", "const s = `a ${`b ${process.pid}`}`;"],
		["a spread", "const copy = { ...process.env };"],
		["a typeof guard", 'if (typeof process !== "undefined") run();'],
		[
			"code after a string holding a comment opener",
			'const open = "/*"; const argv = process.argv; const close = "*/";',
		],
		["code after a regex holding a quote", 'const re = /"/; const argv = process.argv; const q = "x";'],
		["code after a regex whose class holds a slash", 'const re = /[/"]/; const argv = process.argv; const q = "x";'],
		["code after a division", "const half = total / 2; const argv = process.argv; const r = 1 / 4;"],
		["a look-alike of the exempt token", "const v = process.env.__PACKAGE_VERSION__X;"],
		["the exempt token reached through globalThis", "const v = globalThis.process.env.__PACKAGE_VERSION__;"],
		["a ternary branch", "const p = ok ? process : fallback;"],
		["code after a call divided", "const y = f(x) / 2; const a = process.argv; const b = 1 / 4;"],
		["code after a non-null assertion divided", "const y = x! / 2; const a = process.argv; const b = 1 / 4;"],
		[
			"code after an indexed non-null assertion divided",
			"const y = xs[0]! / 2; const a = process.argv; const b = 1 / 4;",
		],
		["code after a postfix increment divided", "const y = i++ / 2; const a = process.argv; const b = 1 / 4;"],
		["code after a postfix decrement divided", "const y = xs[0]-- / 2; const a = process.argv; const b = 1 / 4;"],
		["code after a regex that follows an if condition", "if (x) /\\/*/.test(s);\nconst a = process.argv;\n/* c */"],
		[
			"code after a variable named of, divided",
			"const of = 8; const x = of / 2; const a = process.argv; const y = 8 / 2;",
		],
		["code after a property named of, divided", "const x = o.of / 2; const a = process.argv; const y = 8 / 2;"],
		[
			"code after a regex that follows a while condition",
			"while (f(x)) /\\/*/.test(s);\nconst a = process.argv;\n/* c */",
		],
	] as const;
	for (const [name, text] of reads) {
		it(`flags ${name}`, () => assert.isTrue(SourceBoundary.referencesProcess(text), text));
	}

	const nonReads = [
		["a line comment", "// process.exit(1) is forbidden here"],
		["a block comment", "/* process.cwd() */ const x = 1;"],
		["a string", 'const label = "process.env";'],
		["template text", "const help = `run process.exit to quit`;"],
		["a regex literal", "const re = /process\\.env/g;"],
		["a member of another object", "const pid = child.process;"],
		["an identifier containing the word", 'import { ChildProcess } from "effect/process";'],
		["a private field", "class A { #process = 1; }"],
		["the exempt build-time constant", "const version = process.env.__PACKAGE_VERSION__;"],
		["an object-literal key", "const o = { process: 1, other: 2 };"],
		["an object-literal key after a comma", "const o = {\n\ta: 1,\n\tprocess: 2,\n};"],
		["an interface member", "interface I { a: string; process: string }"],
		["an optional type member", "interface I { process?: string }"],
	] as const;
	for (const [name, text] of nonReads) {
		it(`spares ${name}`, () => assert.isFalse(SourceBoundary.referencesProcess(text), text));
	}

	it("honours extra ignore tokens exactly, not as prefixes", () => {
		assert.isFalse(
			SourceBoundary.referencesProcess("const p = process.platform;", { ignoreTokens: ["process.platform"] }),
		);
		assert.isTrue(
			SourceBoundary.referencesProcess("const p = process.platforms;", { ignoreTokens: ["process.platform"] }),
		);
	});
});

describe("SourceBoundary.importSpecifiers", () => {
	it("reads static, side-effect, re-export, type-only, dynamic and require specifiers, in order", () => {
		const text = [
			'import { a } from "./a.js";',
			'import "./side-effect.js";',
			'export { b } from "./b.js";',
			'export * as c from "./c.js";',
			'import type { D } from "./d.js";',
			'const e = await import("./e.js");',
			"const f = await import(`./f.js`);",
			'const g = require("./g.js");',
			'import h = require("./h.js");',
		].join("\n");
		assert.deepStrictEqual(SourceBoundary.importSpecifiers(text), [
			"./a.js",
			"./side-effect.js",
			"./b.js",
			"./c.js",
			"./d.js",
			"./e.js",
			"./f.js",
			"./g.js",
			"./h.js",
		]);
	});

	it("reads a multi-line import", () => {
		assert.deepStrictEqual(SourceBoundary.importSpecifiers('import {\n\ta,\n\tb,\n} from\n\t"./multi.js";'), [
			"./multi.js",
		]);
	});

	it("reads a dynamic import carrying an options argument", () => {
		assert.deepStrictEqual(
			SourceBoundary.importSpecifiers('const j = await import("./j.json", { with: { type: "json" } });'),
			["./j.json"],
		);
	});

	it("ignores a call whose literal is only the first operand of a computed specifier", () => {
		const text = 'const x = await import("./x" + name);\nconst y = require("./y/" + name);';
		assert.deepStrictEqual(SourceBoundary.importSpecifiers(text), []);
	});

	it("ignores strings that are not specifiers, commented-out imports and computed dynamic imports", () => {
		const text = [
			'const s = "node:process";',
			'// import x from "./gone.js";',
			'const t = obj.require("./not.js");',
			'declare module "./ambient.js" {}',
			"const u = import(`./${name}.js`);",
		].join("\n");
		assert.deepStrictEqual(SourceBoundary.importSpecifiers(text), []);
	});
});

describe("SourceBoundary.importsNode", () => {
	it("matches the node: and bare forms, static or dynamic, and nothing that merely contains the name", () => {
		assert.isTrue(SourceBoundary.importsNode('import { env } from "node:process";', "process"));
		assert.isTrue(SourceBoundary.importsNode('import process from "process";', "process"));
		assert.isTrue(SourceBoundary.importsNode('const p = await import("node:process");', "process"));
		assert.isFalse(SourceBoundary.importsNode('import { ChildProcess } from "effect/process";', "process"));
		assert.isFalse(SourceBoundary.importsNode('const s = "node:process";', "process"));
		assert.isFalse(SourceBoundary.importsNode('import x from "processor";', "process"));
	});
});

describe("SourceBoundary.check", () => {
	it("locates an offence by 1-based line and column in the original text", () => {
		const [offence] = SourceBoundary.check("src/a.ts", "const a = 1;\n\tconst { env } = process;\n", ["process"]);
		assert.strictEqual(offence?.label, "src/a.ts:2:18 process process");
	});

	it("forbidImports matches an exact name, its subpaths, and a trailing-star prefix — nothing else", () => {
		const text = [
			'import { NodeServices } from "@effect/platform-node";',
			'import { App } from "@effected/app/x";',
			'import { Dirs } from "@effected/application";',
			'import { Effect } from "effect";',
		].join("\n");
		const found = SourceBoundary.check("f.ts", text, [{ forbidImports: ["@effect/platform*", "@effected/app"] }]);
		assert.deepStrictEqual(
			found.map((offence) => offence.detail),
			["@effect/platform-node", "@effected/app/x"],
		);
	});

	it("forbidTokens flags each token's exact text in code, as whole text, and names the token", () => {
		const text = [
			"export const version = process.env.__PACKAGE_VERSION__;",
			'const s = "process.env.__PACKAGE_VERSION__";',
			"// process.env.__PACKAGE_VERSION__",
			"const longer = process.env.__PACKAGE_VERSION__S;",
			"const prefixed = xprocess.env.__PACKAGE_VERSION__;",
			"const spaced = process . env.__PACKAGE_VERSION__;",
			"const member = globalThis.process.env.__PACKAGE_VERSION__;",
			"eval(code); evaluate(code);",
		].join("\n");
		const found = SourceBoundary.check("f.ts", text, [
			{ forbidTokens: ["process.env.__PACKAGE_VERSION__", "eval(", "eval("] },
		]);
		assert.deepStrictEqual(
			found.map((offence) => offence.label),
			[
				"f.ts:1:24 forbidTokens process.env.__PACKAGE_VERSION__",
				"f.ts:7:27 forbidTokens process.env.__PACKAGE_VERSION__",
				"f.ts:8:1 forbidTokens eval(",
			],
		);
	});

	describe("promiseInExclusive", () => {
		const rule: BoundaryRule = { promiseInExclusive: {} };
		const details = (text: string, r: BoundaryRule = rule) =>
			SourceBoundary.check("f.ts", text, [r]).map((offence) => `${offence.rule} ${offence.detail}`);

		// `SourceBoundary.hostile.test.ts` holds that this is linear in the run; the quadratic form took about 19 s.
		it("reports nothing for a long run of whitespace after a binding's =", () => {
			assert.deepStrictEqual(details(`const lane =${"\t".repeat(200_000)}x;`), []);
		});

		it("still finds a lane bound across lines, with or without yield* or await", () => {
			for (const binding of ["= yield*\n\tExclusive.make", "=\n\tExclusive.make", "= await  Exclusive . make"]) {
				assert.lengthOf(details(`const lane ${binding};\nlane.run(Effect.promise(() => f()), { timeout: 1 });`), 1);
			}
		});

		it("flags Effect.promise and Effect.runPromise inside the run body of a lane bound from Exclusive.make", () => {
			const text = [
				"const lane = yield* Exclusive.make;",
				'lane.run(Effect.promise(() => f()), { timeout: "1s" });',
				"lane.run(Effect.gen(function* () { yield* Effect.runPromise(g); }), { timeout: 1 });",
			].join("\n");
			assert.deepStrictEqual(details(text), [
				"promiseInExclusive lane.run: Effect.promise",
				"promiseInExclusive lane.run: Effect.runPromise",
			]);
		});

		it("locates the offending call, not the run call", () => {
			const [offence] = SourceBoundary.check(
				"f.ts",
				"const l = yield* Exclusive.make;\nl.run(Effect.promise(f), {});",
				[rule],
			);
			assert.strictEqual(offence?.label, "f.ts:2:7 promiseInExclusive l.run: Effect.promise");
		});

		it("reads receivers from the lanes option when the lane is passed in", () => {
			const text = 'lane.run(Effect.promise(() => f()), { timeout: "1s" });';
			assert.deepStrictEqual(details(text), []);
			assert.deepStrictEqual(details(text, { promiseInExclusive: { lanes: ["lane"] } }), [
				"promiseInExclusive lane.run: Effect.promise",
			]);
		});

		it("spares Exclusive.promise, Effect.tryPromise, strings, comments and an unbound receiver", () => {
			const text = [
				"const lane = yield* Exclusive.make;",
				"lane.run(Exclusive.promise(lane, (s) => f(s)), { timeout: 1 });",
				"lane.run(Effect.tryPromise(() => f()), { timeout: 1 });",
				'lane.run(Effect.succeed("Effect.promise(x)"), { timeout: 1 });',
				"lane.run(Effect.succeed(1) /* Effect.promise( */, { timeout: 1 });",
				"other.run(Effect.promise(() => f()), { timeout: 1 });",
			].join("\n");
			assert.deepStrictEqual(details(text), []);
		});

		it("stops at the run call's closing paren, past template substitutions", () => {
			const text = [
				"const lane = yield* Exclusive.make;",
				"lane.run(Effect.succeed(`a ${f(`(`)} )`), { timeout: 1 });",
				"const later = Effect.promise(() => f());",
			].join("\n");
			assert.deepStrictEqual(details(text), []);
		});

		it("sees a promise inside a template substitution within the body", () => {
			const text = "const lane = yield* Exclusive.make;\nlane.run(Effect.sync(() => `${Effect.runPromise(g)}`), {});";
			assert.deepStrictEqual(details(text), ["promiseInExclusive lane.run: Effect.runPromise"]);
		});

		it("treats a lanes entry literally: a metacharacter neither throws nor widens the match", () => {
			const opts = (lane: string) => ({ promiseInExclusive: { lanes: [lane] } });
			assert.deepStrictEqual(details("a(.run(Effect.promise(f), {});", opts("a(")), [
				"promiseInExclusive a(.run: Effect.promise",
			]);
			assert.deepStrictEqual(details("aXb.run(Effect.promise(f), {});", opts("a.b")), []);
			assert.deepStrictEqual(details("a.b.run(Effect.promise(f), {});", opts("a.b")), [
				"promiseInExclusive a.b.run: Effect.promise",
			]);
		});

		it("sees Effect.promise<T>( and Effect.runPromiseExit( in a lane body", () => {
			const text = [
				"const lane = yield* Exclusive.make;",
				"lane.run(Effect.promise<void>(() => f()), {});",
				"lane.run(Effect.sync(() => Effect.runPromiseExit(g)), {});",
			].join("\n");
			assert.deepStrictEqual(details(text), [
				"promiseInExclusive lane.run: Effect.promise",
				"promiseInExclusive lane.run: Effect.runPromiseExit",
			]);
		});

		it("misses a helper called from the body and a body bound to a variable first (documented limit)", () => {
			const text = [
				"const lane = yield* Exclusive.make;",
				"const body = Effect.promise(() => f());",
				"lane.run(body, {});",
				"lane.run(helper(), {});",
			].join("\n");
			assert.deepStrictEqual(details(text), []);
		});
	});

	describe("forbidImportedNames", () => {
		const rule: BoundaryRule = {
			forbidImportedNames: { from: "@effected/app", names: ["App", "AppStore", "AppCache"] },
		};
		const labels = (text: string, rules: ReadonlyArray<BoundaryRule> = [rule]): ReadonlyArray<string> =>
			SourceBoundary.check("f.ts", text, rules).map((offence) => offence.label);

		it("flags each forbidden imported name at the name, naming it and the module", () => {
			const text = [
				'import { AppConfig, App } from "@effected/app";',
				'import {\n\tAppStore as Store,\n\ttype AppCache,\n} from "@effected/app";',
				'import type { App as AppType } from "@effected/app";',
			].join("\n");
			assert.deepStrictEqual(labels(text), [
				"f.ts:1:21 forbidImportedNames App from @effected/app",
				"f.ts:3:2 forbidImportedNames AppStore from @effected/app",
				"f.ts:4:7 forbidImportedNames AppCache from @effected/app",
				"f.ts:6:15 forbidImportedNames App from @effected/app",
			]);
		});

		it("spares the module's other exports, other modules, a subpath, comments, strings and a local alias", () => {
			const text = [
				'import { AppConfig, AppDirs } from "@effected/app";',
				'import { App } from "./App.js";',
				'import { App as Other } from "@effected/app/testing";',
				'// import { App } from "@effected/app";',
				"const s = 'import { App } from \"@effected/app\"';",
				'import { AppConfig as App } from "@effected/app";',
				'import "@effected/app";',
				'const dynamic = await import("@effected/app");',
			].join("\n");
			assert.deepStrictEqual(labels(text), []);
		});

		it("reads re-exports: a named re-export at the name, an export * at the star", () => {
			const text = [
				'export { AppConfig, App } from "@effected/app";',
				'export * from "@effected/app";',
				'export * as app from "@effected/app";',
				'export { AppConfig as Config } from "@effected/app";',
			].join("\n");
			assert.deepStrictEqual(labels(text), [
				"f.ts:1:21 forbidImportedNames App from @effected/app",
				"f.ts:2:8 forbidImportedNames * from @effected/app",
				"f.ts:3:8 forbidImportedNames * from @effected/app",
			]);
		});

		it("flags a forbidden member of a namespace binding, and spares its other members", () => {
			const text = [
				'import * as app from "@effected/app";',
				"const a = app.App.layer;",
				"const b = app?.AppStore;",
				"const c = app.AppConfig;",
				"const d = other.App;",
				"const e = app.Apparent;",
			].join("\n");
			assert.deepStrictEqual(labels(text), [
				"f.ts:2:15 forbidImportedNames App from @effected/app",
				"f.ts:3:16 forbidImportedNames AppStore from @effected/app",
			]);
		});

		it("flags a string-literal import name by its value, in imports and re-exports", () => {
			const text = [
				'import { "App" as Application, "AppConfig" as Config } from "@effected/app";',
				"import { type 'AppStore' as Store } from \"@effected/app\";",
				'export { "AppCache" as Cache } from "@effected/app";',
				'import { "App" as A } from "./App.js";',
			].join("\n");
			assert.deepStrictEqual(labels(text), [
				"f.ts:1:10 forbidImportedNames App from @effected/app",
				"f.ts:2:15 forbidImportedNames AppStore from @effected/app",
				"f.ts:3:10 forbidImportedNames AppCache from @effected/app",
			]);
		});

		it("reads an import-equals binding as a namespace binding, sparing other requires", () => {
			const text = [
				'import app = require("@effected/app");',
				"const a = app.App.layer;",
				"const b = app.AppConfig;",
				'export import kit = require("@effected/app");',
				"kit.AppStore;",
				'import other = require("./App.js");',
				"other.App;",
				'const plain = require("@effected/app");',
				"plain.App;",
			].join("\n");
			assert.deepStrictEqual(labels(text), [
				"f.ts:2:15 forbidImportedNames App from @effected/app",
				"f.ts:5:5 forbidImportedNames AppStore from @effected/app",
			]);
		});

		it("misses a string-literal name written with an escape (a documented miss)", () => {
			// The backslash is built, not typed, so no tool decodes the escape on the way in.
			const escaped = `${String.fromCodePoint(92)}u0041pp`;
			const text = `import { "${escaped}" as A } from "@effected/app";`;
			assert.deepStrictEqual(labels(text), []);
		});

		it('flags a default import only when "default" is forbidden', () => {
			const text = 'import app, { AppConfig } from "@effected/app";';
			assert.deepStrictEqual(labels(text), []);
			assert.deepStrictEqual(labels(text, [{ forbidImportedNames: { from: "@effected/app", names: ["default"] } }]), [
				"f.ts:1:8 forbidImportedNames default from @effected/app",
			]);
		});

		it("a whole-module forbidImports rule flags the specifier, the named rule only the names", () => {
			const text = 'import { AppConfig } from "@effected/app";';
			assert.deepStrictEqual(labels(text, [{ forbidImports: ["@effected/app"] }]), [
				"f.ts:1:27 forbidImports @effected/app",
			]);
			assert.deepStrictEqual(labels(text), []);
		});
	});

	it("forbidTokens leaves the process rule's exemption of the version constant in force", () => {
		const text = "export const version = process.env.__PACKAGE_VERSION__;";
		assert.deepStrictEqual(SourceBoundary.check("f.ts", text, ["process"]), []);
	});

	it("stdout-write flags a write through any stdout, in code only", () => {
		const text =
			'process.stdout.write("x");\nconst { stdout } = process;\nstdout.write(line);\nconst s = "stdout.write";\n// stdout.write';
		assert.deepStrictEqual(lines(text, "stdout-write"), [1, 3]);
	});

	it("stdout-write flags an end that writes a final chunk, never an end without one", () => {
		const text =
			'process.stdout.end("x");\nprocess.stdout.end();\nstdout?.end( line );\nstdout.end( );\nconst endless = stdout.ending;';
		assert.deepStrictEqual(lines(text, "stdout-write"), [1, 3]);
		assert.deepStrictEqual(
			SourceBoundary.check("main.ts", 'process.stdout.end("x");', ["stdout-write"]).map((offence) => offence.detail),
			["stdout.end"],
		);
	});

	it("console flags every reference to the global console, never core's Console service", () => {
		const text =
			'console.log("a");\nglobalThis.console.error(e);\nconst c = yield* Console.Console;\nlogger.console;\n// console.log';
		assert.deepStrictEqual(lines(text, "console"), [1, 2]);
	});

	it("is conservative about a local binding named console: there is no scope analysis, so it is flagged", () => {
		assert.deepStrictEqual(lines('const console = yield* Console.Console;\nconsole.log("x");', "console"), [1, 2]);
	});
});

describe("SourceBoundary.check console-stdout", () => {
	const flagged = [
		["console.log", 'console.log("x");'],
		["console.info", 'console.info("x");'],
		["console.debug", 'console.debug("x");'],
		["console.table", "console.table(rows);"],
		["console.dir", "console.dir(value);"],
		["console.dirxml", "console.dirxml(value);"],
		["console.count", 'console.count("x");'],
		["console.group", 'console.group("x");'],
		["console.time", 'console.time("x");'],
		["a stdout method through globalThis", 'globalThis.console.log("x");'],
		["a stdout method through optional chaining", 'console?.log("x");'],
		["a longer name that starts with a stderr method", 'console.errors("x");'],
		["a bare alias", 'const c = console;\nc.log("x");'],
		["console passed as an argument", "register(console);"],
		["a computed member", "console[method](x);"],
		["a computed member whose key is a stderr method's name", 'console["error"](x);'],
		["a spread", "const copy = { ...console };"],
	] as const;
	for (const [name, text] of flagged) {
		it(`flags ${name}`, () => assert.isNotEmpty(lines(text, "console-stdout"), text));
	}

	const spared = [
		["console.error", 'console.error("x");'],
		["console.warn", 'console.warn("x");'],
		["console.trace", 'console.trace("x");'],
		["console.assert", 'console.assert(ok, "x");'],
		["a stderr method through globalThis", "globalThis.console.error(e);"],
		["a stderr method through optional chaining", 'console?.warn("x");'],
		["a stderr method on the next line", 'console\n\t.error("x");'],
		["a stderr method read, not called", "const warn = console.warn;"],
		["core's Console service", "const current = yield* Console.Console;"],
		["core's Console module functions", 'yield* Console.log("x");'],
		[
			"a string, a comment and template text",
			'const s = "console.log";\n// console.log("x")\nconst t = `console.log`;',
		],
	] as const;
	for (const [name, text] of spared) {
		it(`spares ${name}`, () => assert.deepStrictEqual(lines(text, "console-stdout"), [], text));
	}

	it("names the member it flagged, or the bare global", () => {
		const found = SourceBoundary.check("f.ts", 'console.error("e");\nconsole.log("x");\nconst c = console;', [
			"console-stdout",
		]);
		assert.deepStrictEqual(
			found.map((offence) => offence.label),
			["f.ts:2:1 console-stdout console.log", "f.ts:3:11 console-stdout console"],
		);
	});

	it("positive control: console, on the same text, flags the stderr calls console-stdout spares", () => {
		const text = 'console.error("x");\nconsole.warn("x");\nconsole.trace("x");\nconsole.assert(ok);';
		assert.deepStrictEqual(lines(text, "console"), [1, 2, 3, 4]);
		assert.deepStrictEqual(lines(text, "console-stdout"), []);
	});
});

/** The OffenceRule a fixture's rule reports under. */
const kindOf = (rule: BoundaryRule): OffenceRule =>
	typeof rule === "string"
		? rule
		: "forbidTokens" in rule
			? "forbidTokens"
			: "forbidImportedNames" in rule
				? "forbidImportedNames"
				: "forbidImports";

describe("SourceBoundary.fixtures", () => {
	it("every shipped fixture behaves as it claims (the consumer's positive control)", () => {
		assert.deepStrictEqual(SourceBoundary.verifyFixtures(), []);
	});

	it("covers both polarities for every rule kind", () => {
		const kinds = new Set(SourceBoundary.fixtures.map((fixture) => kindOf(fixture.rule)));
		for (const kind of kinds) {
			const own = SourceBoundary.fixtures.filter((fixture) => kindOf(fixture.rule) === kind);
			assert.isTrue(
				own.some((fixture) => fixture.flagged),
				`${kind} has a flagged fixture`,
			);
			assert.isTrue(
				own.some((fixture) => !fixture.flagged),
				`${kind} has a spared fixture`,
			);
		}
		assert.strictEqual(kinds.size, 8);
	});
});

describe("SourceBoundary on the real tree", () => {
	// ConfigDependencyHooks.ts embeds a node program (REPLAY_SCRIPT) as template
	// text: it reads process.argv, writes process.stdout and calls import(url),
	// all as TEXT that this module never executes.
	const file = resolve(dirname(fileURLToPath(import.meta.url)), "../src/ConfigDependencyHooks.ts");
	const text = readFileSync(file, "utf8");
	const open = text.indexOf("const REPLAY_SCRIPT = `");
	const script = text.slice(text.indexOf("`", open) + 1, text.indexOf("\n`;", open));

	it("positive control: the embedded script, lexed as code, does read process and write stdout", () => {
		assert.isAbove(script.length, 1000, "the REPLAY_SCRIPT body was located");
		assert.isAbove(SourceBoundary.check("script.js", script, ["process"]).length, 2);
		assert.strictEqual(SourceBoundary.check("script.js", script, ["stdout-write"]).length, 1);
	});

	it("spares the process reads and the stdout write that sit in REPLAY_SCRIPT's template text", () => {
		const offences = SourceBoundary.check("src/ConfigDependencyHooks.ts", text, ["process", "stdout-write", "console"]);
		assert.deepStrictEqual(
			offences.map((offence) => offence.label),
			[],
		);
		assert.notInclude(SourceBoundary.importSpecifiers(text), "url");
		assert.include(SourceBoundary.importSpecifiers(text), "effect/process");
	});
});

describe("SourceBoundary.platformFree", () => {
	const rule = SourceBoundary.platformFree(builtinModules);

	it("flags a bare built-in, a node: built-in and a platform package", () => {
		const text = [
			'import fs from "fs";',
			'import { join } from "node:path";',
			'import { NodeServices } from "@effect/platform-node";',
		].join("\n");
		assert.deepStrictEqual(lines(text, rule), [1, 2, 3]);
	});

	it("spares effect and a relative import", () => {
		assert.deepStrictEqual(lines('import { Effect } from "effect";\nimport { a } from "./a.js";', rule), []);
	});

	it("is exactly node:*, @effect/platform* and the caller's list", () => {
		assert.deepStrictEqual(SourceBoundary.platformFree(["fs"]), {
			forbidImports: ["node:*", "@effect/platform*", "fs"],
		});
	});
});

describe("SourceBoundary import allowlists and import forms", () => {
	const labels = (text: string, rule: BoundaryRule): ReadonlyArray<string> =>
		SourceBoundary.check("f.ts", text, [rule]).map((offence) => offence.label);
	const TEXT = [
		'import { Effect } from "effect";',
		'import * as Schema from "effect/Schema";',
		'import { a } from "./a.js";',
		'import { b } from "../b.js";',
		'import { chunk } from "lodash";',
		'export * from "effect-extra";',
		'const t = await import("./telemetry.js");',
		'const fs = require("node:fs");',
	].join("\n");

	it("allowImports reports every import outside the list, matched like forbidImports", () => {
		assert.deepStrictEqual(labels(TEXT, { allowImports: ["effect", "./*"] }), [
			"f.ts:4:19 allowImports ../b.js",
			"f.ts:5:23 allowImports lodash",
			"f.ts:6:15 allowImports effect-extra",
			"f.ts:8:20 allowImports node:fs",
		]);
	});

	it("a relative specifier is matched where it lands, so a climb through ./.. leaves ./*", () => {
		const text = [
			'import { a } from "./../x.js";',
			'import { b } from "./sub/../c.js";',
			'import { c } from "./sub/../../y.js";',
			'import { d } from "./.././z.js";',
		].join("\n");
		assert.deepStrictEqual(labels(text, { allowImports: ["./*"] }), [
			"f.ts:1:19 allowImports ./../x.js",
			"f.ts:3:19 allowImports ./sub/../../y.js",
			"f.ts:4:19 allowImports ./.././z.js",
		]);
		// A forbid entry sees the folded specifier too: ./../x.js lands on ../x.js.
		assert.deepStrictEqual(labels(text, { forbidImports: ["../x.js"] }), ["f.ts:1:19 forbidImports ./../x.js"]);
	});

	it("an empty allowImports list reports every import", () => {
		assert.strictEqual(labels(TEXT, { allowImports: [] }).length, 8);
	});

	it("forms narrows either rule to the import forms it names", () => {
		const forbidAll = { forbidImports: ["./telemetry.js", "node:fs", "effect"] } as const;
		assert.deepStrictEqual(labels(TEXT, forbidAll), [
			"f.ts:1:24 forbidImports effect",
			"f.ts:2:25 forbidImports effect/Schema",
			"f.ts:7:24 forbidImports ./telemetry.js",
			"f.ts:8:20 forbidImports node:fs",
		]);
		assert.deepStrictEqual(labels(TEXT, { ...forbidAll, forms: ["dynamic"] }), [
			"f.ts:7:24 forbidImports ./telemetry.js",
		]);
		assert.deepStrictEqual(labels(TEXT, { ...forbidAll, forms: ["require"] }), ["f.ts:8:20 forbidImports node:fs"]);
		assert.deepStrictEqual(labels(TEXT, { ...forbidAll, forms: ["static"] }), [
			"f.ts:1:24 forbidImports effect",
			"f.ts:2:25 forbidImports effect/Schema",
		]);
		assert.deepStrictEqual(labels(TEXT, { allowImports: ["effect", "./*"], forms: ["static"] }), [
			"f.ts:4:19 allowImports ../b.js",
			"f.ts:5:23 allowImports lodash",
			"f.ts:6:15 allowImports effect-extra",
		]);
	});

	it("forbids the static import of a module and allows its dynamic import, and the inverse", () => {
		const staticForm = 'import { start } from "./telemetry.js";';
		const dynamicForm = 'const { start } = await import("./telemetry.js");';
		const onlyDynamic = { forbidImports: ["./telemetry.js"], forms: ["static"] } as const;
		const onlyStatic = { forbidImports: ["./telemetry.js"], forms: ["dynamic"] } as const;
		assert.lengthOf(labels(staticForm, onlyDynamic), 1);
		assert.deepStrictEqual(labels(dynamicForm, onlyDynamic), []);
		assert.lengthOf(labels(dynamicForm, onlyStatic), 1);
		assert.deepStrictEqual(labels(staticForm, onlyStatic), []);
	});

	it("reads an import-equals declaration as static and a plain require call as require", () => {
		const rule = (forms: ReadonlyArray<"static" | "require">): BoundaryRule => ({ forbidImports: ["x"], forms });
		for (const text of [
			'import m = require("x");',
			'import type m = require("x");',
			'export import m = require("x");',
		]) {
			assert.lengthOf(labels(text, rule(["static"])), 1, text);
			assert.deepStrictEqual(labels(text, rule(["require"])), [], text);
		}
		for (const text of ['const m = require("x");', 'm = require("x");', 'o.import = require("x");']) {
			assert.lengthOf(labels(text, rule(["require"])), 1, text);
			assert.deepStrictEqual(labels(text, rule(["static"])), [], text);
		}
	});
});

describe("SourceBoundary forbidTokens entries that can never match", () => {
	const refusal = (entry: string): BoundaryRuleError => {
		try {
			SourceBoundary.check("f.ts", "const x = 1;", [{ forbidTokens: ["eval(", entry] }]);
		} catch (error) {
			if (error instanceof BoundaryRuleError) return error;
			throw error;
		}
		return assert.fail(`${JSON.stringify(entry)} was accepted`);
	};

	it("a quoted entry is refused, naming the entry and pointing at forbidImports", () => {
		for (const entry of ['from "./telemetry.js"', '"effect/reactivity"', "'x'", "`x`"]) {
			const error = refusal(entry);
			assert.strictEqual(error.reason, "quoted");
			assert.strictEqual(error.entry, entry);
			assert.include(error.message, JSON.stringify(entry));
			assert.include(error.message, "forbidImports");
		}
	});

	it("a comment opener and the empty string are refused too", () => {
		assert.strictEqual(refusal("// TODO").reason, "comment");
		assert.strictEqual(refusal("/* x").reason, "comment");
		assert.strictEqual(refusal("").reason, "empty");
	});

	it("positive control: the quoted entry really never matched, while its unquoted form does", () => {
		const text = 'import { a } from "./telemetry.js";\nconst o = { process: 1 };';
		assert.deepStrictEqual(
			SourceBoundary.check("f.ts", text, [{ forbidImports: ["./telemetry.js"] }]).map((o) => o.label),
			["f.ts:1:19 forbidImports ./telemetry.js"],
		);
		assert.deepStrictEqual(
			SourceBoundary.check("f.ts", text, [{ forbidTokens: ["process", "a"] }]).map((o) => o.label),
			["f.ts:1:10 forbidTokens a", "f.ts:2:13 forbidTokens process"],
		);
	});

	it("an entry does match an object-literal key and a type member, where the process rule does not", () => {
		const text = "const o = { process: 1 };\ninterface I { process?: string }";
		assert.deepStrictEqual(
			SourceBoundary.check("f.ts", text, [{ forbidTokens: ["process"] }]).map((o) => o.label),
			["f.ts:1:13 forbidTokens process", "f.ts:2:15 forbidTokens process"],
		);
		assert.deepStrictEqual(SourceBoundary.check("f.ts", text, ["process"]), []);
	});
});
