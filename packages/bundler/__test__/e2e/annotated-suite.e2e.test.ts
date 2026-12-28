// @module-tag e2e
/**
 * A real package's own test suite, run against its build with `pureCalls` on and tree-shaken as a consumer's bundler
 * would: a mark on a call that had to run deletes it, and the test that needed it fails.
 *
 * Run it with `EFFECTED_ANNOTATED=1 EFFECTED_ANNOTATED_PACKAGE=git pnpm exec vitest run --project @effected/bundler
 * --coverage.enabled=false annotated-suite`. The package is a directory of `packages/`, `files` when none is named. It is
 * opt-in because it follows another package's source and runs that package's whole suite twice.
 *
 * It copies the package under this package's own `dist`, inside the workspace that answers its `catalog:` and
 * `workspace:` specifiers, and builds the copy with the package's own config. Each test file is then bundled beside
 * itself, `../src/X.js` resolving to the built `X.js`. The bundling is the point: a test that only imported the built
 * module would load it whole, and no mark would matter. The copy's tests run from source and again as bundles, under one
 * config, and every test must end the same way in both.
 *
 * A suite may use all of what it imports, and then no mark matters to it: the line it prints says how much the
 * marks let the bundler drop. So the run ends with a control, a registering call added to the copy that must be dropped,
 * and whose test must fail against the marked build and pass from source.
 *
 * A module a test replaces with `vi.mock` stays an import of the built file, since vitest cannot replace what is inlined.
 */
import {
	appendFileSync,
	cpSync,
	globSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import { Effect, Layer, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Plugin } from "rolldown";
import { rolldown } from "rolldown";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";
import { EffectedConfigFile } from "../../src/config/EffectedConfigFile.js";

const PACKAGE = resolve(import.meta.dirname, "../..");
const NAME = process.env.EFFECTED_ANNOTATED_PACKAGE ?? "files";
const SOURCE = resolve(PACKAGE, "..", NAME);
const VITEST = join(
	dirname(createRequire(join(PACKAGE, "../../package.json")).resolve("vitest/package.json")),
	"vitest.mjs",
);
const TIMEOUT = 1_800_000;

/**
 * The test files that cannot run against a build, by package, each with what its bundling must fail with. A build trims a
 * module to what the package's entries use, so a test of an export only tests use has nothing to import.
 */
const LEFT_OUT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	git: {
		"__test__/run.metrics.test.ts": '"available" is not exported by',
		"__test__/run.test.ts": '"available" is not exported by',
	},
};

const discovery = WorkspaceDiscovery.layer().pipe(
	Layer.provideMerge(WorkspaceRoot.layer),
	Layer.provideMerge(NodeServices.layer),
);

const isWithin = (dir: string, file: string): boolean => file.startsWith(`${dir}${sep}`);

/** Builds the package at `cwd` with its own config and `pureCalls`, and answers its published directory. */
const build = (cwd: string, pureCalls: boolean) =>
	Effect.gen(function* () {
		const { config } = yield* EffectedConfigFile.load({ cwd });
		const result = yield* Bundler.build({
			cwd,
			config: PackageBuildConfig.make({ ...config.package.build, meta: false, pureCalls }),
			bundle: config.package.bundle,
			noExe: true,
			plugins: [],
			ci: false,
		});
		const issues = JSON.parse(readFileSync(result.issuesPath, "utf-8")) as { buildOk: boolean; errors: unknown[] };
		assert.strictEqual(issues.buildOk, true);
		assert.deepStrictEqual(issues.errors, []);
		return join(cwd, "dist", "prod", "npm", "pkg");
	});

interface Bundled {
	/** The text of every chunk, by file name. */
	readonly chunks: ReadonlyMap<string, string>;
	/** Every module the chunks hold. */
	readonly modules: ReadonlyArray<string>;
}

/** Bundles one test file of the package at `cwd` as its consumer's bundler would, against the build in `built`. */
const bundleTest = async (cwd: string, built: string, test: string): Promise<Bundled> => {
	const src = join(cwd, "src");
	const tests = join(cwd, "__test__");
	/** The built file a source module is published as, or the path itself when it is one already. */
	const builtOf = (path: string): string | undefined =>
		isWithin(src, path) ? join(built, relative(src, path)) : isWithin(built, path) ? path : undefined;
	const mocked = new Set(
		[...readFileSync(test, "utf-8").matchAll(/^vi\.mock\("(\.[^"]+)"/gm)].map((match) =>
			builtOf(resolve(dirname(test), match[1] ?? "")),
		),
	);
	const plugin: Plugin = {
		name: "annotated-suite",
		resolveId(id, importer) {
			if (importer === undefined) return null;
			if (!id.startsWith(".")) return { id, external: true };
			const file = builtOf(resolve(dirname(importer), id));
			if (file === undefined) return null;
			return mocked.has(file) ? { id: file, external: "absolute" } : { id: file, moduleSideEffects: false };
		},
		transform(code, id) {
			if (!isWithin(tests, id)) return null;
			// A helper's text moves into the test's bundle, so what it locates by its own path is written out.
			return code
				.replaceAll("import.meta.url", JSON.stringify(pathToFileURL(id).href))
				.replaceAll("import.meta.dirname", JSON.stringify(dirname(id)))
				.replace(/^vi\.mock\("(\.[^"]+)"/gm, (whole, path: string) => {
					const file = builtOf(resolve(dirname(id), path));
					return file === undefined ? whole : `vi.mock(${JSON.stringify(file)}`;
				});
		},
	};
	const bundle = await rolldown({ cwd, input: test, platform: "node", plugins: [plugin], logLevel: "warn" });
	const stem = basename(test, ".ts");
	const { output } = await bundle.generate({
		entryFileNames: `${stem}.js`,
		chunkFileNames: `${stem}.chunk-[name]-[hash].js`,
		// The build in one chunk and each helper in its own: a `vi.mock` factory runs before the test's own chunk does, and
		// loads its helper alone.
		codeSplitting: {
			groups: [
				{ name: "built", test: (id) => isWithin(built, id) },
				{ name: (id) => basename(id, ".ts"), test: (id) => isWithin(tests, id) && id !== test },
			],
		},
	});
	const chunks = output.filter((each) => each.type === "chunk");
	return {
		chunks: new Map(chunks.map((chunk) => [chunk.fileName, chunk.code])),
		modules: chunks.flatMap((chunk) => chunk.moduleIds),
	};
};

/** Each bundled test file, and why each of the others could not be bundled. */
const bundleTests = (cwd: string, built: string, files: ReadonlyArray<string>) =>
	Effect.promise(async () => {
		const bundles: Array<Bundled & { readonly file: string }> = [];
		const refused = new Map<string, string>();
		for (const file of files) {
			await bundleTest(cwd, built, join(cwd, file)).then(
				(bundled) => bundles.push({ file, ...bundled }),
				(error: unknown) => refused.set(file, String(error)),
			);
		}
		return { bundles, refused };
	});

/** How much code the bundles keep, aside from the marks and the parentheses a printer puts around a marked call. */
const keptSize = (bundles: ReadonlyArray<Bundled>): number =>
	bundles
		.flatMap(({ chunks }) => [...chunks.values()])
		.reduce((size, code) => size + code.replaceAll(/\/\* [#@]__PURE__ \*\/ |[()]/g, "").length, 0);

/** Writes each bundle beside the test it was made from. */
const writeBundles = (cwd: string, bundles: ReadonlyArray<Bundled & { readonly file: string }>): void => {
	for (const { file, chunks } of bundles) {
		for (const [name, code] of chunks) writeFileSync(join(cwd, dirname(file), name), code);
	}
};

const PROBE = "__test__/annotated-probe.test.ts";
/** A bound call that is really a side effect, and the test that needs it: what a wrong mark looks like. */
const PROBE_FILES: Readonly<Record<string, string>> = {
	"src/annotated-probe.ts": `const names: Array<string> = [];
export const registered = names.push("probe");
export const list = (): ReadonlyArray<string> => names;
`,
	[PROBE]: `import { assert, it } from "@effect/vitest";
import { AnnotatedProbe } from "../src/index.js";
it("sees what loading the module registered", () => assert.deepStrictEqual(AnnotatedProbe.list(), ["probe"]));
`,
};

const Report = Schema.Struct({
	testResults: Schema.Array(
		Schema.Struct({
			name: Schema.String,
			message: Schema.String,
			assertionResults: Schema.Array(Schema.Struct({ fullName: Schema.String, status: Schema.String })),
		}),
	),
});

/** Runs the copy's test files with the given extension, and answers each file's tests, as `status: name`, sorted. */
const runSuite = (cwd: string, extension: "ts" | "js", include = `__test__/**/*.test.${extension}`) =>
	Effect.gen(function* () {
		const configFile = join(cwd, `annotated-${extension}.config.mjs`);
		const reportFile = join(cwd, `annotated-${extension}.json`);
		// Loading a source module in the bundled run is an error, so a test that got past the bundling cannot pass on it.
		const refuseSource = `{
	name: "refuse-source",
	enforce: "pre",
	load(id) {
		if (id.startsWith(${JSON.stringify(join(cwd, "src") + sep)})) throw new Error("the source was loaded: " + id);
	},
}`;
		writeFileSync(
			configFile,
			`export default {
	root: ${JSON.stringify(cwd)},
	plugins: [${extension === "js" ? refuseSource : ""}],
	test: {
		include: [${JSON.stringify(include)}],
		exclude: ["**/node_modules/**", "**/*.hostile.test.*", "__test__/{fixtures,snapshots,utils}/**"],
		pool: "forks",
		strictTags: false,
		testTimeout: 120000,
		hookTimeout: 120000,
		reporters: ["json"],
		outputFile: ${JSON.stringify(reportFile)},
	},
};
`,
		);
		// Without what the outer vitest told its own worker.
		const env = Object.fromEntries(
			Object.entries(process.env).filter(([name]) => !/^(?:VITEST|VITE_|TEST$)/.test(name)),
		);
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const exitCode = yield* spawner.exitCode(
			ChildProcess.make(process.execPath, [VITEST, "run", "--config", configFile], {
				cwd,
				env,
				stdin: "ignore",
				stdout: "ignore",
				stderr: "inherit",
			}),
		);
		const report = yield* Schema.decodeEffect(Schema.fromJsonString(Report))(readFileSync(reportFile, "utf-8"));
		const files = new Map(
			report.testResults.map(({ name, message, assertionResults }) => [
				relative(cwd, name).slice(0, -".ts".length),
				assertionResults.length === 0
					? [`failed to load: ${message}`]
					: assertionResults.map(({ fullName, status }) => `${status}: ${fullName}`).sort(),
			]),
		);
		return { exitCode, files };
	});

const passed = (files: ReadonlyMap<string, ReadonlyArray<string>>): number =>
	[...files.values()].flat().filter((test) => test.startsWith("passed: ")).length;

describe.skipIf(process.env.EFFECTED_ANNOTATED !== "1")(`the suite of ${NAME}, against its marked build`, () => {
	it.effect(
		"passes the tests it passes from source, with every module tree-shaken",
		() =>
			Effect.acquireUseRelease(
				Effect.sync(() => {
					mkdirSync(join(PACKAGE, "dist"), { recursive: true });
					const scratch = mkdtempSync(join(PACKAGE, "dist", "annotated-"));
					const cwd = join(scratch, NAME);
					cpSync(SOURCE, cwd, {
						recursive: true,
						filter: (path) => !["dist", "node_modules", ".turbo"].includes(relative(SOURCE, path)),
					});
					symlinkSync(join(SOURCE, "node_modules"), join(cwd, "node_modules"));
					// Its siblings beside it, for a test that reads one by path.
					for (const sibling of readdirSync(dirname(SOURCE))) {
						if (sibling !== NAME) symlinkSync(join(dirname(SOURCE), sibling), join(scratch, sibling));
					}
					return { scratch, cwd };
				}),
				({ cwd }) =>
					Effect.gen(function* () {
						const files = globSync("__test__/**/*.test.ts", { cwd }).filter(
							(file) => !file.endsWith(".hostile.test.ts"),
						);
						const plain = (yield* bundleTests(cwd, yield* build(cwd, false), files)).bundles;
						// Last, so the build a test reads for itself is the marked one.
						const built = yield* build(cwd, true);
						const { bundles: marked, refused } = yield* bundleTests(cwd, built, files);
						const leftOut = LEFT_OUT[NAME] ?? {};
						assert.deepStrictEqual(
							[...refused.keys()].sort(),
							Object.keys(leftOut).sort(),
							[...refused.values()].join("\n"),
						);
						for (const [file, why] of Object.entries(leftOut)) assert.include(refused.get(file), why);

						// The bundles hold the build and never the source.
						const modules = marked.flatMap((bundled) => bundled.modules);
						assert.deepStrictEqual(
							modules.filter((id) => isWithin(join(cwd, "src"), id)),
							[],
						);
						assert.isTrue(modules.some((id) => isWithin(built, id)));
						assert.isAtMost(keptSize(marked), keptSize(plain));

						writeBundles(cwd, marked);
						const source = yield* runSuite(cwd, "ts");
						const compared = new Map([...source.files].filter(([file]) => !(`${file}.ts` in leftOut)));
						const annotated = yield* runSuite(cwd, "js");
						process.stderr.write(
							`${NAME}: ${passed(source.files)} tests of ${source.files.size} files passed from source; ` +
								`${passed(compared)} of them, in ${compared.size} files, have a bundle, and ${passed(annotated.files)} passed against ` +
								`the marked build; the marks dropped ${keptSize(plain) - keptSize(marked)} of ${keptSize(plain)} characters\n` +
								Object.entries(leftOut)
									.map(([file, why]) => `${NAME}: left out ${file}: ${why}\n`)
									.join(""),
						);
						assert.strictEqual(source.exitCode, 0);
						assert.strictEqual(source.files.size, files.length);
						assert.isAbove(passed(source.files), 0);
						const differing = [...compared].flatMap(([file, tests]) => {
							const got = annotated.files.get(file) ?? ["never ran"];
							const expected = new Set(tests);
							const unexpected = got.filter((test) => !expected.has(test));
							return unexpected.length === 0 && got.length === tests.length ? [] : [{ file, unexpected }];
						});
						assert.deepStrictEqual(differing, []);
						assert.strictEqual(annotated.exitCode, 0);
						assert.strictEqual(passed(annotated.files), passed(compared));

						// The control, last because it changes the package: a wrong mark is dropped here, and the run says so.
						for (const [name, text] of Object.entries(PROBE_FILES)) writeFileSync(join(cwd, name), text);
						appendFileSync(join(cwd, "src", "index.ts"), 'export * as AnnotatedProbe from "./annotated-probe.js";\n');
						writeBundles(cwd, (yield* bundleTests(cwd, yield* build(cwd, true), [PROBE])).bundles);
						const sourceProbe = yield* runSuite(cwd, "ts", PROBE);
						assert.strictEqual(sourceProbe.exitCode, 0);
						assert.strictEqual(passed(sourceProbe.files), 1);
						const markedProbe = yield* runSuite(cwd, "js", PROBE.replace(/ts$/, "js"));
						assert.notStrictEqual(markedProbe.exitCode, 0);
						assert.deepStrictEqual([...markedProbe.files.values()].flat(), [
							"failed: sees what loading the module registered",
						]);
					}).pipe(Effect.provide(discovery)),
				({ scratch }) => Effect.sync(() => rmSync(scratch, { recursive: true, force: true })),
			),
		TIMEOUT,
	);
});
