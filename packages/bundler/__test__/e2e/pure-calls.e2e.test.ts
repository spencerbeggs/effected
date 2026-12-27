// @module-tag e2e
/**
 * `pureCalls` through the real tsdown: the published JavaScript marks each call a module binds while it loads, so a
 * consumer's bundler drops the ones it does not use, and the package still works when nothing is dropped.
 */
import { execFileSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import type { OutputOptions } from "rolldown";
import { rolldown } from "rolldown";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";

const EFFECT = realpathSync(resolve(import.meta.dirname, "../../node_modules/effect"));
const TIMEOUT = 120_000;

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A fresh directory holding `files`, with the workspace's `effect` installed in it. */
const makeRoot = (label: string, files: Readonly<Record<string, string>>): string => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), `bundler-pure-calls-${label}-`)));
	roots.push(root);
	mkdirSync(join(root, "node_modules"));
	symlinkSync(EFFECT, join(root, "node_modules", "effect"));
	for (const [name, text] of Object.entries(files)) {
		mkdirSync(dirname(join(root, name)), { recursive: true });
		writeFileSync(join(root, name), text);
	}
	return root;
};

const FILES: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({
		name: "@fixture/pure",
		version: "1.0.0",
		private: true,
		type: "module",
		sideEffects: false,
		exports: { ".": "./src/index.ts", "./Scale": "./src/Scale.ts", "./Registry": "./src/Registry.ts" },
		peerDependencies: { effect: "*" },
		publishConfig: { access: "public" },
	}),
	"tsconfig.json": JSON.stringify({
		compilerOptions: {
			module: "nodenext",
			moduleResolution: "nodenext",
			target: "es2023",
			strict: true,
			skipLibCheck: true,
			types: [],
		},
		include: ["src"],
	}),
	"src/index.ts": ["Failure", "Live", "Registry", "Scale", "Shape", "Store"]
		.map((name) => `export * as ${name} from "./${name}.js";\n`)
		.join(""),
	"src/Store.ts": `import { Context } from "effect";
export const storeUnit = (n: number): number => n;
export class Store extends Context.Service<Store, { readonly get: (key: string) => number }>()("fixture/Store") {}
`,
	"src/Live.ts": `import { Effect, Layer } from "effect";
import { Store } from "./Store.js";
export const liveUnit = (n: number): number => n;
export const layerLive = Layer.effect(Store, Effect.succeed({ get: (key: string) => key.length }));
`,
	"src/Shape.ts": `import { Schema } from "effect";
export const shapeUnit = (n: number): number => n;
export class Shape extends Schema.Class<Shape>("fixture/Shape")({
	side: Schema.Number,
	label: Schema.optionalKey(Schema.String),
}) {
	static readonly decode = Schema.decodeUnknownEffect(Shape);
	get area(): number {
		return this.side ** 2;
	}
}
`,
	"src/Failure.ts": `import { Data } from "effect";
export const failureUnit = (n: number): number => n;
export class Failure extends Data.TaggedError("Failure")<{ readonly why: string }> {}
`,
	// It calls one plain function of each other module. That alone puts every one of them in a consumer's graph, as a
	// real package's modules do, and leaves the bundler to judge their other statements one by one.
	"src/Scale.ts": `import { dual } from "effect/Function";
import { failureUnit } from "./Failure.js";
import { liveUnit } from "./Live.js";
import { shapeUnit } from "./Shape.js";
import { storeUnit } from "./Store.js";
const unit = (n: number) => failureUnit(liveUnit(shapeUnit(storeUnit(n))));
export const scale: {
	(by: number): (value: number) => number;
	(value: number, by: number): number;
} = dual(2, (value: number, by: number) => unit(value * by));
`,
	"src/Registry.ts": `const names: Array<string> = [];
const register = (name: string): number => names.push(name);
export const registered = register("fixture/registered");
export const list = (): ReadonlyArray<string> => names;
`,
};

type Config = typeof PackageBuildConfig.Encoded;

/** Builds a fresh copy of the fixture, with `files` written over it, and answers its published directory. */
const build = (config: Config, files: Readonly<Record<string, string>> = {}) =>
	Effect.gen(function* () {
		const cwd = makeRoot("build", { ...FILES, ...files });
		yield* Bundler.build({
			cwd,
			config: yield* Schema.decodeUnknownEffect(PackageBuildConfig)({ meta: false, ...config }),
			bundle: undefined,
			noExe: true,
			plugins: [],
			ci: true,
		});
		return join(cwd, "dist", "prod", "npm", "pkg");
	}).pipe(Effect.provide(NodeServices.layer));

/** A directory with the published package installed in it. */
const install = (pkg: string, files: Readonly<Record<string, string>> = {}): string => {
	const consumer = makeRoot("consumer", {
		"package.json": JSON.stringify({ name: "consumer", type: "module" }),
		...files,
	});
	cpSync(pkg, join(consumer, "node_modules", "@fixture", "pure"), { recursive: true });
	return consumer;
};

/**
 * What a consumer's bundler makes of a program importing the published package. Rolldown's default drops dead code and
 * keeps names.
 */
const bundled = (pkg: string, source: string, output: OutputOptions = {}) =>
	Effect.promise(async () => {
		const consumer = install(pkg, { "main.js": source });
		const bundle = await rolldown({ cwd: consumer, input: "main.js", external: /^effect(\/|$)/ });
		const { output: written } = await bundle.generate(output);
		assert.strictEqual(written.length, 1);
		return written[0].code;
	});

const read = (dir: string, name: string): string => readFileSync(join(dir, name), "utf-8");

const issuesOf = (pkg: string) =>
	JSON.parse(read(pkg, "../../issues.json")) as Record<
		"errors" | "warnings" | "suppressed",
		ReadonlyArray<{ readonly code?: string; readonly source: string; readonly text: string }>
	>;

/** What only the four modules the consumer does not use contain: text no bundler setting renames. */
const OTHERS = ["fixture/Store", "Layer.effect", "fixture/Shape", "TaggedError"];

/** A program that uses every module of the package, bound to `pure`, and prints what it got. */
const PROGRAM = `
const { Effect } = effect;
const { Failure, Live, Scale, Shape, Store } = pure;
const program = Effect.gen(function* () {
	const store = yield* Store.Store;
	const shape = yield* Shape.Shape.decode({ side: 3 });
	const why = yield* Effect.fail(new Failure.Failure({ why: "no" })).pipe(
		Effect.catchTag("Failure", (failure) => Effect.succeed(failure.why)),
	);
	return [store.get("four"), shape.area, shape instanceof Shape.Shape, why, Scale.scale(2, 3), Scale.scale(3)(2)];
}).pipe(Effect.provide(Live.layerLive));
Effect.runPromise(program).then((got) => process.stdout.write(JSON.stringify(got)));
`;
const PROGRAM_RESULT = [4, 9, true, "no", 6, 6];

const run = (cwd: string, file: string): unknown =>
	JSON.parse(execFileSync(process.execPath, [file], { cwd, encoding: "utf-8", env: { PATH: process.env.PATH ?? "" } }));

describe("a package built with pureCalls", () => {
	it.effect(
		"a consumer of one module drops the other four",
		() =>
			Effect.gen(function* () {
				const plain = yield* build({ pureCalls: false });
				const marked = yield* build({ pureCalls: true });
				for (const source of [
					'import { Scale } from "@fixture/pure";\nconsole.log(Scale.scale(2, 3));\n',
					'import { scale } from "@fixture/pure/Scale";\nconsole.log(scale(2, 3));\n',
				]) {
					const kept = yield* bundled(plain, source);
					const dropped = yield* bundled(marked, source);
					for (const code of [kept, dropped]) assert.include(code, "dual(2");
					for (const other of OTHERS) {
						assert.include(kept, other, `unmarked: ${source}`);
						assert.notInclude(dropped, other, `marked: ${source}`);
					}
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"a bundler that keeps property reads keeps a schema class for its fields, and drops the rest",
		() =>
			Effect.gen(function* () {
				const source = 'import { scale } from "@fixture/pure/Scale";\nconsole.log(scale(2, 3));\n';
				const code = yield* bundled(yield* build({ pureCalls: true }), source, { minify: false });
				assert.deepStrictEqual(
					OTHERS.filter((other) => code.includes(other)),
					["fixture/Shape"],
				);
				assert.include(code, "side: Schema.Number");
			}),
		TIMEOUT,
	);

	it.effect(
		"everything still works when it is all imported",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ pureCalls: true });
				const source = `import * as effect from "effect";\nimport * as pure from "@fixture/pure";\n${PROGRAM}`;
				const consumer = install(pkg, { "main.js": source, "bundle.js": yield* bundled(pkg, source) });
				assert.deepStrictEqual(run(consumer, "main.js"), PROGRAM_RESULT);
				assert.deepStrictEqual(run(consumer, "bundle.js"), PROGRAM_RESULT);
			}),
		TIMEOUT,
	);

	it.effect(
		"a bound side effect in an excluded module survives",
		() =>
			Effect.gen(function* () {
				const source =
					'import { list } from "@fixture/pure/Registry";\nprocess.stdout.write(JSON.stringify(list()));\n';
				const runs = (pkg: string) =>
					Effect.map(bundled(pkg, source), (code) => run(install(pkg, { "bundle.js": code }), "bundle.js"));
				assert.deepStrictEqual(yield* runs(yield* build({ pureCalls: { exclude: ["src/Registry.ts"] } })), [
					"fixture/registered",
				]);
				// The hazard the opt-out is for: nothing reads the binding, so the marked call and its effect are gone.
				assert.deepStrictEqual(yield* runs(yield* build({ pureCalls: true })), []);
			}),
		TIMEOUT,
	);

	it.effect(
		"an awaited call survives when only the call made on its result is unused",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build(
					{ pureCalls: true },
					{
						"src/Registry.ts": `const names: Array<string> = [];
const boot = async () => {
	names.push("fixture/boot");
	return { db: (name: string) => name };
};
export const db = (await boot()).db("x");
export const list = (): ReadonlyArray<string> => names;
`,
					},
				);
				const source =
					'import { list } from "@fixture/pure/Registry";\nprocess.stdout.write(JSON.stringify(list()));\n';
				for (const output of [{}, { minify: true }, { minify: false }]) {
					const consumer = install(pkg, { "bundle.js": yield* bundled(pkg, source, output) });
					assert.deepStrictEqual(run(consumer, "bundle.js"), ["fixture/boot"], JSON.stringify(output));
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"a dual package's .cjs is marked and requires",
		() =>
			Effect.gen(function* () {
				for (const declarations of ["rollup", "modules"] as const) {
					for (const minify of [false, true]) {
						const pkg = yield* build({ format: ["esm", "cjs"], declarations, minify, pureCalls: true });
						const label = `${declarations}, minify ${minify}`;
						// The rollup's declaration pass writes the entry again as one file. The other mode keeps a file per module.
						const cjs = read(pkg, declarations === "rollup" ? "index.cjs" : "Live.cjs");
						assert.match(cjs, /= ?\/\* @__PURE__ \*\/ [\w$.]+\.Layer\.effect\(/, label);
						assert.notMatch(cjs, /\*\/ ?require\(/, label);
						const consumer = install(pkg, {
							"main.cjs": `const effect = require("effect");\nconst pure = require("@fixture/pure");\n${PROGRAM}`,
						});
						assert.deepStrictEqual(run(consumer, "main.cjs"), PROGRAM_RESULT, label);
					}
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"warns once of an exclude that matches no module, unless a rule suppresses it",
		() =>
			Effect.gen(function* () {
				// `src/Registry.ts` is in the override's pass alone, and `src/Shape.ts` in the base's.
				const config: Config = {
					format: ["esm", "cjs"],
					overrides: [{ entries: ["./Registry"], format: ["esm"] }],
					pureCalls: { exclude: ["src/Registry.ts", "./src/Shape.ts", "src/Gone.ts"] },
				};
				const issues = issuesOf(yield* build(config));
				const found = issues.warnings.filter(({ code }) => code === "pure-calls-exclude-unmatched");
				assert.deepStrictEqual(
					found.map(({ source, text }) => [source, /"[^"]+"/.exec(text)?.[0]]),
					[["config", '"src/Gone.ts"']],
				);

				const rule = { messageId: "pure-calls-exclude-unmatched", pattern: "Gone" };
				const quiet = issuesOf(yield* build({ ...config, meta: { tsdoc: { suppressWarnings: [rule] } } }));
				assert.notInclude(
					quiet.warnings.map(({ code }) => code),
					"pure-calls-exclude-unmatched",
				);
				assert.include(
					quiet.suppressed.map(({ code }) => code),
					"pure-calls-exclude-unmatched",
				);
			}),
		TIMEOUT,
	);
});
