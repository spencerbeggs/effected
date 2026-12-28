// Ported from savvy-web/systems packages/bundler/__test__/run*.test.ts on 2026-11-06, with seams in place of argv targets
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, afterEach, assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { FileSystem, Layer, Path } from "effect";
import { Effect, Schema } from "effect";
import { vi } from "vitest";
import type { BundlerBuildOptions, BundlerPackageJson, BundlerSeams } from "../src/Bundler.js";
import { Bundler } from "../src/Bundler.js";
import { BundlerError } from "../src/BundlerError.js";
import { BundleConfig, PackageBuildConfig } from "../src/config/BuildConfig.js";
import { BuildConfigError } from "../src/errors.js";
import type { RunExeBuildOptions } from "../src/exe/build.js";
import type { GenerateMetaOptions } from "../src/meta/generate.js";
import type { RunMetaPassOptions } from "../src/meta/run-pass.js";
import type { BuildTargetGroupsOptions } from "../src/passes/build-target-groups.js";
import { buildTargetGroups } from "../src/passes/build-target-groups.js";
import type { BuildReport } from "../src/report/schema.js";
import { EmittedFile } from "../src/report/schema.js";

const decodeConfig = Schema.decodeUnknownSync(PackageBuildConfig);

/**
 * Runs a build over a filesystem: a fresh empty volume unless the case names one, so the orchestrator's own reads and
 * writes never reach the host disk.
 */
const buildIn = (
	options: BundlerBuildOptions,
	layer: Layer.Layer<FileSystem.FileSystem | Path.Path> = MemoryFileSystem.makeSync().layer,
) => Bundler.build(options).pipe(Effect.provide(layer));

/**
 * The host disk, for a case running the real `buildTargetGroups` or `buildEmittedManifest`: both still read and write
 * real files, and the orchestrator must see what they wrote.
 */
const onDisk = NodeServices.layer;

/**
 * The real `buildTargetGroups` as a seam. The seam stays promise-typed while the pass is an Effect over `FileSystem`
 * and `Path`, so it runs on the host disk, as the orchestrator's own reads in these cases do.
 */
const realBuildTargetGroups = (options: BuildTargetGroupsOptions): Promise<void> =>
	Effect.runPromise(buildTargetGroups(options).pipe(Effect.provide(onDisk)));

/** A volume and the package directory a case seeds in it. */
const volume = (): { readonly handle: MemoryFileSystemHandle; readonly cwd: string } => ({
	handle: MemoryFileSystem.makeSync(),
	cwd: "/ws/pkg",
});

const tmpDirs: string[] = [];
const makeTmp = (): string => {
	const dir = mkdtempSync(join(tmpdir(), "bundler-build-"));
	tmpDirs.push(dir);
	return dir;
};
afterEach(() => {
	vi.unstubAllEnvs();
});
afterAll(() => {
	for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

interface IssuesCall {
	readonly cwd: string;
	readonly target: string;
	readonly reports: ReadonlyArray<BuildReport>;
	readonly buildOk: boolean;
	readonly failure?: { readonly name?: string | undefined; readonly message: string };
}

/**
 * A build with every side effect replaced, recording what reached each seam. `meta` defaults to `false` here
 * because most cases are not about the meta pass.
 */
const harness = (input: {
	readonly config?: Record<string, unknown>;
	readonly pkg?: BundlerPackageJson;
	readonly seams?: Partial<BundlerSeams>;
	readonly options?: Partial<BundlerBuildOptions>;
}) => {
	const builds: BuildTargetGroupsOptions[] = [];
	const issues: IssuesCall[] = [];
	const bindings: string[] = [];
	const metas: RunMetaPassOptions[] = [];
	const exes: RunExeBuildOptions[] = [];
	const tsconfigs: Array<{ cwd: string; jsx: unknown }> = [];
	const options: BundlerBuildOptions = {
		cwd: "/abs/pkg",
		config: decodeConfig({ meta: false, ...input.config }),
		bundle: undefined,
		noExe: false,
		plugins: [],
		ci: false,
		...input.options,
		seams: {
			readPackageJson: () => input.pkg ?? { name: "base", version: "1.2.3", exports: { ".": "./src/index.ts" } },
			readTsconfigJsx: () => ({}),
			writeTsconfig: (cwd, jsx) => {
				tsconfigs.push({ cwd, jsx });
				return "/fake/tsconfig.json";
			},
			buildTargetGroups: async (o) => {
				builds.push(o);
			},
			writeTargetsBinding: (cwd) => {
				const path = join(cwd, "dist", "prod", "targets.json");
				bindings.push(path);
				return path;
			},
			runMetaPass: async (o) => {
				metas.push(o);
			},
			runExeBuild: async (o) => {
				exes.push(o);
			},
			writeIssues: (o) => {
				issues.push(o);
				return `${o.cwd}/dist/prod/issues.json`;
			},
			...input.seams,
		},
	};
	return { options, builds, issues, bindings, metas, exes, tsconfigs };
};

const firstBuild = (builds: ReadonlyArray<BuildTargetGroupsOptions>): BuildTargetGroupsOptions => {
	const build = builds[0];
	if (build === undefined) assert.fail("buildTargetGroups was not called");
	return build;
};

describe("Bundler.build orchestration", () => {
	it.effect("builds one npm group named after the package when no targets are declared", () =>
		Effect.gen(function* () {
			const h = harness({});
			yield* buildIn(h.options);
			assert.deepStrictEqual(firstBuild(h.builds).groups, [{ id: "npm", name: "base" }]);
			assert.strictEqual(h.builds.length, 1);
		}),
	);

	it.effect("reads the version for the __PACKAGE_VERSION__ define from package.json", () =>
		Effect.gen(function* () {
			const h = harness({});
			yield* buildIn(h.options);
			assert.strictEqual(firstBuild(h.builds).version, "1.2.3");
		}),
	);

	it.effect("forwards the injected tsconfig path and always asks for the prod declarations tree", () =>
		Effect.gen(function* () {
			const h = harness({});
			yield* buildIn(h.options);
			assert.deepStrictEqual(h.tsconfigs, [{ cwd: "/abs/pkg", jsx: undefined }]);
			const build = firstBuild(h.builds);
			assert.strictEqual(build.tsconfigPath, "/fake/tsconfig.json");
			assert.strictEqual(build.emitDeclarations, true);
			assert.strictEqual(build.emitDts, true);
		}),
	);

	// JSX reaches the build through the generated tsconfig, never as a top-level option forwarded to rolldown.
	const writtenCompilerOptions = (build: BuildTargetGroupsOptions) =>
		(JSON.parse(readFileSync(build.tsconfigPath, "utf-8")) as { compilerOptions: Record<string, unknown> })
			.compilerOptions;
	const jsxSeams = (jsx: { jsx?: string; jsxImportSource?: string }): Partial<BundlerSeams> => {
		// Leaves the default tsconfig writer in place by dropping the harness's fake below.
		return { readTsconfigJsx: () => jsx as never };
	};
	// The real writer goes through FileSystem into the host tmpdir, which these cases then read: run them on disk.
	const realTsconfig = (h: ReturnType<typeof harness>): BundlerBuildOptions => {
		const { writeTsconfig: _dropped, ...seams } = h.options.seams ?? {};
		return { ...h.options, cwd: makeTmp(), seams };
	};

	it.effect("infers automatic jsx from tsconfig and writes it into the generated tsconfig", () =>
		Effect.gen(function* () {
			const h = harness({ seams: jsxSeams({ jsx: "react-jsx", jsxImportSource: "preact" }) });
			yield* buildIn(realTsconfig(h), onDisk);
			const co = writtenCompilerOptions(firstBuild(h.builds));
			assert.strictEqual(co.jsx, "react-jsx");
			assert.strictEqual(co.jsxImportSource, "preact");
		}),
	);

	it.effect("lets an explicit classic jsx override win over tsconfig inference", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { jsx: { runtime: "classic" } },
				seams: jsxSeams({ jsx: "react-jsx", jsxImportSource: "react" }),
			});
			yield* buildIn(realTsconfig(h), onDisk);
			const co = writtenCompilerOptions(firstBuild(h.builds));
			assert.strictEqual(co.jsx, "react");
			assert.isUndefined(co.jsxImportSource);
		}),
	);

	it.effect("writes no jsx into the tsconfig when neither tsconfig nor config request it", () =>
		Effect.gen(function* () {
			const h = harness({ seams: jsxSeams({}) });
			yield* buildIn(realTsconfig(h), onDisk);
			assert.isUndefined(writtenCompilerOptions(firstBuild(h.builds)).jsx);
		}),
	);

	it.effect("forwards every configured build setting", () =>
		Effect.gen(function* () {
			const h = harness({
				config: {
					format: ["esm", "cjs"],
					externals: ["typescript"],
					bundle: ["inlined"],
					bundledPackages: ["@commitlint/types"],
					dtsExternals: ["effect", "@effect/platform"],
					bundleNodeModules: true,
					minify: true,
					emitDts: false,
					define: { "process.env.FLAG": '"on"' },
				},
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.deepStrictEqual(build.format, ["esm", "cjs"]);
			assert.deepStrictEqual(build.externals, ["typescript"]);
			assert.deepStrictEqual(build.bundle, ["inlined"]);
			assert.deepStrictEqual(build.bundledPackages, ["@commitlint/types"]);
			assert.deepStrictEqual(build.dtsExternals, ["effect", "@effect/platform"]);
			assert.strictEqual(build.bundleNodeModules, true);
			assert.strictEqual(build.minify, true);
			assert.strictEqual(build.emitDts, false);
			assert.deepStrictEqual(build.define, { "process.env.FLAG": '"on"' });
		}),
	);

	it.effect("forwards copy to the passes as decoded", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { copy: ["../shared/schemas", { from: "assets/*.png", to: "img", flatten: false }] },
			});
			yield* buildIn(h.options);
			const copy = firstBuild(h.builds).copy;
			assert.strictEqual(copy?.[0], "../shared/schemas");
			assert.deepInclude(copy?.[1], { from: "assets/*.png", to: "img", flatten: false });
		}),
	);

	it.effect("refuses a copy destination outside pkg/, before any pass", () =>
		Effect.gen(function* () {
			for (const to of ["../outside", "/abs/elsewhere", "a/../../b"]) {
				const h = harness({ config: { copy: [{ from: "x", to }] } });
				const failure = yield* Effect.flip(buildIn(h.options));
				assert.instanceOf(failure, BuildConfigError);
				assert.strictEqual(failure.path, "copy");
				assert.isEmpty(h.builds);
			}
		}),
	);

	it.effect("refuses copy on a package with no JS pass to run it", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { copy: ["x"], exe: { fileName: "tool", targets: [{ platform: "darwin", arch: "arm64" }] } },
				pkg: { name: "tool", version: "1.0.0", exports: { ".": "./src/bin.ts" } },
			});
			const failure = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(failure, BuildConfigError);
			assert.strictEqual(failure.path, "copy");
		}),
	);

	it.effect("hands meta.localPaths to the meta pass, and validates them against the package", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const h = harness({
				config: { meta: { localPaths: ["../models/pkg"] } },
				options: { cwd },
			});
			yield* buildIn(h.options, handle.layer);
			assert.deepStrictEqual(h.metas[0]?.meta.localPaths, ["../models/pkg"]);

			// A file in the way is found relative to the package, wherever the process is.
			handle.write(join(cwd, "not-a-dir"), "");
			const blocked = harness({ config: { meta: { localPaths: ["not-a-dir"] } }, options: { cwd } });
			const failure = yield* Effect.flip(buildIn(blocked.options, handle.layer));
			assert.instanceOf(failure, BuildConfigError);
			assert.strictEqual(failure.path, "meta.localPaths");
		}),
	);

	it.effect("warns, without failing, on an exports pattern matching nothing in the emitted package", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const pkg = join(cwd, "dist", "prod", "npm", "pkg");
			const emit = (exportsMap: unknown, files: ReadonlyArray<string> = []): void => {
				handle.write(join(pkg, "package.json"), JSON.stringify({ exports: exportsMap }));
				for (const file of files) handle.write(join(pkg, file), "{}");
			};
			const warningsOf = (h: ReturnType<typeof harness>) =>
				h.issues[0]?.reports[0]?.targetGroups.flatMap((group) => group.warnings) ?? [];

			emit({ "./schemas/*.json": "./schemas/*.json" });
			const unmatched = harness({
				options: { cwd },
				seams: {
					buildTargetGroups: async (o) => {
						o.collector?.registerGroup("npm", []);
					},
				},
			});
			const result = yield* buildIn(unmatched.options, handle.layer);
			assert.strictEqual(unmatched.issues[0]?.buildOk, true);
			assert.isDefined(result);
			const warning = warningsOf(unmatched)[0];
			assert.strictEqual(warning?.code, "exports-pattern-unmatched");
			assert.strictEqual(warning?.source, "config");
			assert.strictEqual(warning?.level, "warn");
			assert.include(warning?.text ?? "", "./schemas/*.json");

			emit({ "./schemas/*.json": "./schemas/*.json" }, ["schemas/run.json"]);
			const matched = harness({ options: { cwd } });
			yield* buildIn(matched.options, handle.layer);
			assert.deepStrictEqual(warningsOf(matched), []);

			// A literal target that is not a file warns too (#1259).
			handle.remove(pkg);
			emit({ "./foo": "./dist/foo.js" });
			const literal = harness({ options: { cwd } });
			yield* buildIn(literal.options, handle.layer);
			const literalWarning = warningsOf(literal)[0];
			assert.strictEqual(literalWarning?.code, "exports-pattern-unmatched");
			assert.include(literalWarning?.text ?? "", "./dist/foo.js");
			assert.include(literalWarning?.text ?? "", "is not a file");

			// So does a bin target that is not a file.
			handle.write(join(pkg, "package.json"), JSON.stringify({ bin: { tool: "bin/tool.js" } }));
			const binTarget = harness({ options: { cwd } });
			yield* buildIn(binTarget.options, handle.layer);
			const binWarning = warningsOf(binTarget)[0];
			assert.strictEqual(binWarning?.code, "exports-pattern-unmatched");
			assert.include(binWarning?.text ?? "", 'The bin "tool" points at "bin/tool.js"');
		}),
	);

	it.effect("builds each module of a source wildcard as an entry an override can name", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			for (const name of ["index", "Vault", "Lock"]) handle.write(join(cwd, "src", `${name}.ts`), "");
			const pkg = { name: "base", version: "1.0.0", exports: { ".": "./src/index.ts", "./*": "./src/*.ts" } };
			const h = harness({
				options: { cwd },
				pkg,
				config: { overrides: [{ entries: ["./Lock"], format: ["esm", "cjs"] }] },
			});
			yield* buildIn(h.options, handle.layer);
			assert.deepStrictEqual(h.builds[0]?.entry, { index: "./src/index.ts", Vault: "./src/Vault.ts" });
			assert.deepStrictEqual(h.builds[0]?.overrides?.[0]?.entry, { Lock: "./src/Lock.ts" });

			handle.write(join(cwd, "src", "stray.ts"), "");
			const refused = harness({ options: { cwd }, pkg });
			const failure = yield* Effect.flip(buildIn(refused.options, handle.layer));
			assert.instanceOf(failure, BuildConfigError);
			assert.include(failure.message, "./src/stray.ts");
			assert.strictEqual(refused.builds.length, 0);
		}),
	);

	it.effect("names a null key for a bin or exe source beside a source wildcard", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			for (const name of ["index", "Vault", "bin"]) handle.write(join(cwd, "src", `${name}.ts`), "");
			const pkg = { name: "base", version: "1.0.0", exports: { ".": "./src/index.ts", "./*": "./src/*.ts" } };
			// An exe that names no entry is compiled from `src/bin.ts`.
			const exe = { fileName: "tool", targets: [{ platform: "darwin", arch: "arm64" }] };
			for (const h of [
				harness({ options: { cwd }, pkg: { ...pkg, bin: { tool: "./src/bin.ts" } } }),
				harness({ options: { cwd }, pkg, config: { exe } }),
			]) {
				const failure = yield* Effect.flip(buildIn(h.options, handle.layer));
				assert.instanceOf(failure, BuildConfigError);
				assert.include(failure.message, '"./bin": null');
			}
		}),
	);

	it.effect("warns of two hand-written keys that differ only in case, unless a rule suppresses it", () =>
		Effect.gen(function* () {
			const pkg = {
				name: "base",
				version: "1.0.0",
				exports: { ".": "./src/index.ts", "./Vault": "./src/a.ts", "./vault": "./src/b.ts" },
			};
			const reportOf = (config: Record<string, unknown>) =>
				Effect.gen(function* () {
					const h = harness({ pkg, config, seams: { runMetaPass: async () => {} } });
					yield* buildIn(h.options);
					const group = h.issues[0]?.reports[0]?.targetGroups[0];
					return { warnings: group?.warnings ?? [], suppressed: group?.suppressed ?? [] };
				});
			const { warnings, suppressed } = yield* reportOf({});
			assert.strictEqual(warnings.length, 1);
			assert.deepInclude(warnings[0], { source: "config", level: "warn", code: "exports-case-collision" });
			assert.include(warnings[0]?.text ?? "", '"./Vault" and "./vault"');
			assert.deepStrictEqual(suppressed, []);
			const quiet = yield* reportOf({
				meta: { tsdoc: { suppressWarnings: [{ messageId: "exports-case-collision", pattern: "vault" }] } },
			});
			assert.deepStrictEqual(quiet.warnings, []);
			assert.deepStrictEqual(
				quiet.suppressed.map(({ code }) => code),
				["exports-case-collision"],
			);
		}),
	);

	it.effect("refuses two export keys over one source file in modules mode alone", () =>
		Effect.gen(function* () {
			const pkg = {
				name: "base",
				version: "1.0.0",
				exports: { ".": "./src/index.ts", "./a/Vault": "./src/Vault.ts", "./Safe": { import: "./dist/Vault.js" } },
			};
			const modules = harness({ pkg, config: { declarations: "modules" } });
			const failure = yield* Effect.flip(buildIn(modules.options));
			assert.instanceOf(failure, BuildConfigError);
			assert.strictEqual(failure.path, 'exports."./Safe"');
			assert.include(failure.message, '"./a/Vault" and "./Safe" both name "src/Vault.ts"');
			assert.strictEqual(modules.builds.length, 0);
			const rollup = harness({ pkg });
			yield* buildIn(rollup.options);
			assert.strictEqual(rollup.builds.length, 1);
		}),
	);

	it.effect("omits the settings a default config leaves empty, so the passes see them absent", () =>
		Effect.gen(function* () {
			const h = harness({});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			for (const key of [
				"bundle",
				"bundledPackages",
				"dtsExternals",
				"bundleNodeModules",
				"minify",
				"define",
				"overrides",
				"dualExports",
				"subdirExports",
				"looseFiles",
				"copy",
				"extraPlugins",
				"exeRewrite",
			]) {
				assert.isFalse(key in build, `${key} should be absent`);
			}
			assert.deepStrictEqual(build.format, ["esm"]);
		}),
	);

	it.effect("always passes the manifest drop list, the empty one included, so stripping always runs", () =>
		Effect.gen(function* () {
			const empty = harness({});
			yield* buildIn(empty.options);
			assert.deepStrictEqual(firstBuild(empty.builds).drop, []);
			const listed = harness({ config: { manifest: { drop: ["scripts"] } } });
			yield* buildIn(listed.options);
			assert.deepStrictEqual(firstBuild(listed.builds).drop, ["scripts"]);
		}),
	);

	it.effect("normalizes looseFiles and forwards them", () =>
		Effect.gen(function* () {
			const h = harness({
				config: {
					bundleNodeModules: true,
					looseFiles: { "pnpmfile.mjs": "./src/pnpmfile.ts", "pnpmfile.cjs": "./src/pnpmfile.ts" },
				},
			});
			yield* buildIn(h.options);
			assert.deepStrictEqual(firstBuild(h.builds).looseFiles, [
				{
					outFile: "pnpmfile.mjs",
					entryName: "pnpmfile",
					source: "./src/pnpmfile.ts",
					format: "esm",
					fixedExtension: true,
				},
				{
					outFile: "pnpmfile.cjs",
					entryName: "pnpmfile",
					source: "./src/pnpmfile.ts",
					format: "cjs",
					fixedExtension: true,
				},
			]);
		}),
	);

	it.effect("forwards loaded plugins as extraPlugins, by identity", () =>
		Effect.gen(function* () {
			const plugin = { name: "virtual-module" };
			const h = harness({ options: { plugins: [plugin] } });
			yield* buildIn(h.options);
			assert.strictEqual(firstBuild(h.builds).extraPlugins?.[0], plugin);
		}),
	);
});

describe("Bundler.build overrides", () => {
	const twoExports: BundlerPackageJson = {
		name: "base",
		version: "1.0.0",
		exports: {
			"./changesets/markdownlint": "./src/changesets/markdownlint.ts",
			"./commitlint": "./src/commitlint/index.ts",
		},
	};

	it.effect("partitions override entries out of the base set and threads dualExports", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: twoExports,
				config: {
					overrides: [
						{ entries: ["./changesets/markdownlint"], format: ["esm", "cjs"], bundle: ["@savvy-web/silk-effects"] },
					],
				},
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.deepStrictEqual(build.entry, { commitlint: "./src/commitlint/index.ts" });
			assert.strictEqual(build.overrides?.length, 1);
			assert.deepStrictEqual(build.overrides?.[0]?.entry, {
				"changesets-markdownlint": "./src/changesets/markdownlint.ts",
			});
			assert.deepStrictEqual(build.overrides?.[0]?.format, ["esm", "cjs"]);
			assert.deepStrictEqual(build.overrides?.[0]?.bundle, ["@savvy-web/silk-effects"]);
			assert.deepStrictEqual([...(build.dualExports as Set<string>)], ["./changesets/markdownlint"]);
		}),
	);

	it.effect("threads base export keys into dualExports when the base format includes cjs", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: { ...twoExports, exports: { ".": "./src/index.ts", ...(twoExports.exports as object) } },
				config: {
					format: ["esm", "cjs"],
					overrides: [{ entries: ["./changesets/markdownlint"], format: ["esm", "cjs"], bundleNodeModules: true }],
				},
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.deepStrictEqual([...(build.dualExports as Set<string>)].sort(), [
				".",
				"./changesets/markdownlint",
				"./commitlint",
			]);
			assert.deepStrictEqual(build.entry, { index: "./src/index.ts", commitlint: "./src/commitlint/index.ts" });
		}),
	);

	it.effect("leaves dualExports unset for an empty override table, keeping the uniform cjs behaviour", () =>
		Effect.gen(function* () {
			const h = harness({ config: { format: ["esm", "cjs"], overrides: [] } });
			yield* buildIn(h.options);
			assert.isFalse("dualExports" in firstBuild(h.builds));
		}),
	);

	const runtimePkg: BundlerPackageJson = {
		name: "rspress-plugin-fixture",
		version: "1.0.0",
		exports: { ".": "./src/index.ts", "./runtime": "./src/runtime/index.tsx" },
	};

	it.effect("forwards an override's platform and css into its partition", () =>
		Effect.gen(function* () {
			const css = { modules: { localsConvention: "camelCaseOnly", namedExport: false } };
			const h = harness({
				pkg: runtimePkg,
				config: { overrides: [{ entries: ["./runtime"], platform: "browser", css, externals: ["react", "@theme"] }] },
			});
			yield* buildIn(h.options);
			const ov = firstBuild(h.builds).overrides?.[0];
			assert.strictEqual(ov?.platform, "browser");
			assert.deepStrictEqual(ov?.css, css);
			assert.deepStrictEqual(ov?.entry, { runtime: "./src/runtime/index.tsx" });
		}),
	);

	it.effect("constructs an outSubdir partition with entry index and subdirExports", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: runtimePkg,
				config: { overrides: [{ entries: ["./runtime"], outSubdir: "runtime", platform: "browser" }] },
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.strictEqual(build.overrides?.[0]?.outSubdir, "runtime");
			assert.deepStrictEqual(build.overrides?.[0]?.entry, { index: "./src/runtime/index.tsx" });
			assert.deepStrictEqual(build.entry, { index: "./src/index.ts" });
			assert.deepStrictEqual([...(build.subdirExports ?? [])], ["./runtime"]);
		}),
	);

	const rejected = (overrides: ReadonlyArray<unknown>, pattern: RegExp) =>
		Effect.gen(function* () {
			const h = harness({ pkg: runtimePkg, config: { overrides } });
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BuildConfigError);
			assert.match(error.message, pattern);
			assert.strictEqual(h.builds.length, 0);
		});

	it.effect("rejects an override entry with no ./ prefix before building", () =>
		rejected([{ entries: ["runtime"] }], /must be a canonical export path/),
	);
	it.effect("rejects an override naming an export that is not a build entry", () =>
		rejected([{ entries: ["./does-not-exist"], outSubdir: "runtime" }], /is not a build entry/),
	);
	it.effect("rejects an outSubdir override pinning more than one export", () =>
		rejected([{ entries: [".", "./runtime"], outSubdir: "runtime" }], /must pin exactly one export path \(got 2\)/),
	);
});

describe("Bundler.build validation", () => {
	const refused = (input: Parameters<typeof harness>[0], pattern: RegExp) =>
		Effect.gen(function* () {
			const h = harness(input);
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BuildConfigError);
			assert.match(error.message, pattern);
			assert.strictEqual(h.builds.length, 0);
			assert.strictEqual(h.exes.length, 0);
			assert.strictEqual(h.bindings.length, 0);
			return h;
		});
	const withTargets = (targets: unknown): BundlerPackageJson => ({
		name: "pkg",
		version: "1.0.0",
		exports: { ".": "./src/index.ts" },
		publishConfig: { targets },
	});

	it.effect("fails before any build when a target has a dangling from", () =>
		refused({ pkg: withTargets({ a: { from: "nope", registry: "https://r" } }) }, /Config validation failed/),
	);
	it.effect("fails before any build on a from+name collision", () =>
		refused(
			{ pkg: withTargets({ npm: true, a: { from: "npm", name: "@s/x", registry: "https://r" } }) },
			/Config validation failed/,
		),
	);
	it.effect("fails before any build on an exe with no inferable targets", () =>
		refused({ config: { exe: { fileName: "tool" } } }, /no targets/),
	);
	it.effect("fails an exe config that resolves to more than one binary", () =>
		refused(
			{
				config: {
					exe: [
						{ fileName: "a", targets: [{ platform: "linux", arch: "x64" }] },
						{ fileName: "b", targets: [{ platform: "linux", arch: "x64" }] },
					],
				},
			},
			/exactly one binary with one target \(got 2 spec/,
		),
	);
	it.effect("fails an explicit meta table in a package with no exports map", () =>
		refused(
			{ pkg: { name: "pkg", version: "1.0.0" }, config: { meta: { optimistic: true } } },
			/requires an exports map/,
		),
	);

	it.effect("does not treat a default meta table as a request for a model", () =>
		Effect.gen(function* () {
			const h = harness({ pkg: { name: "pkg", version: "1.0.0", bin: "./src/bin.ts" }, config: { meta: {} } });
			yield* buildIn(h.options);
			assert.strictEqual(h.builds.length, 1);
		}),
	);

	it.effect("refuses a collision between an ambient output and a JS entry", () =>
		refused(
			{ pkg: { name: "p", version: "1.0.0", exports: { "./a/b": "./src/a/b.ts", "./a-b": "./src/a-b.d.ts" } } },
			/collides with the JS build entry/,
		),
	);

	it.effect("refuses a condition-object export the build cannot point at, before any JS pass", () =>
		refused(
			{
				pkg: { name: "p", version: "1.0.0", exports: { ".": "./src/index.ts", "./foo": { require: "./src/foo.ts" } } },
			},
			/exports\."\.\/foo"/,
		),
	);

	it.effect("refuses a ./dist/*.js pattern export before any pass (#1259)", () =>
		refused(
			{ pkg: { name: "p", version: "1.0.0", exports: { ".": "./src/index.ts", "./*": "./dist/*.js" } } },
			/exports\."\.\/\*".*pattern over build sources/,
		),
	);

	it.effect("refuses an exe source inside a condition object before any pass (#1259)", () =>
		refused(
			{
				pkg: { name: "p", version: "1.0.0", exports: { ".": { import: "./src/bin.ts" } } },
				config: { exe: { fileName: "tool", targets: [{ platform: "darwin", arch: "arm64" }] } },
			},
			/exports\."\.".*exe source/,
		),
	);

	it.effect("names the validate phase when setup throws something other than a config fault", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					readTsconfigJsx: () => {
						throw new Error("unreadable tsconfig");
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "validate");
			assert.strictEqual(h.builds.length, 0);
		}),
	);

	it.effect("refuses a types-only package", () =>
		refused({ pkg: { name: "p", version: "1.0.0", exports: { "./types": "./src/types.d.ts" } } }, /types-only package/),
	);

	it.effect("validates before it writes anything but the tsconfig", () =>
		Effect.gen(function* () {
			const h = yield* refused({ pkg: withTargets({ a: { from: "nope", registry: "https://r" } }) }, /validation/);
			assert.strictEqual(h.metas.length, 0);
			assert.strictEqual(h.issues.length, 1);
		}),
	);
});

describe("Bundler.build targets", () => {
	const pkg = (targets: unknown): BundlerPackageJson => ({
		name: "base",
		version: "1.0.0",
		exports: { ".": "./src/index.ts" },
		publishConfig: { targets },
	});

	it.effect("builds one group per resolved prod group and writes the binding once", () =>
		Effect.gen(function* () {
			const h = harness({ pkg: pkg({ npm: true, github: "@scope/base" }) });
			const result = yield* buildIn(h.options);
			const groups = firstBuild(h.builds).groups;
			assert.deepStrictEqual(groups.map((g) => g.id).sort(), ["github", "npm"]);
			assert.strictEqual(groups.find((g) => g.id === "github")?.name, "@scope/base");
			assert.strictEqual(h.bindings.length, 1);
			assert.strictEqual(result.targetsPath, "/abs/pkg/dist/prod/targets.json");
		}),
	);

	it.effect("ignores the legacy array form of publishConfig.targets", () =>
		Effect.gen(function* () {
			const h = harness({ pkg: pkg(["npm", "github"]) });
			yield* buildIn(h.options);
			assert.deepStrictEqual(firstBuild(h.builds).groups, [{ id: "npm", name: "base" }]);
		}),
	);

	it.effect("records a config warning when every target is prerelease-only", () =>
		Effect.gen(function* () {
			const h = harness({ pkg: pkg({ npm: { releases: "prerelease" } }) });
			const result = yield* buildIn(h.options);
			const warning = result.report.targetGroups[0]?.warnings[0];
			assert.strictEqual(warning?.source, "config");
			assert.strictEqual(warning?.code, "targets-no-final-release");
		}),
	);

	it.effect("records no config warning when a target still receives final versions", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: pkg({ npm: { releases: "stable" }, pnpr: { from: "npm", registry: "https://r.test" } }),
			});
			const result = yield* buildIn(h.options);
			assert.isFalse(JSON.stringify(result.report).includes("targets-no-final-release"));
		}),
	);

	it.effect("writes the real targets.json and issues.json under dist/prod", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const h = harness({ options: { cwd } });
			const { writeTargetsBinding: _b, writeIssues: _i, ...seams } = h.options.seams ?? {};
			const result = yield* buildIn({ ...h.options, seams }, handle.layer);
			assert.strictEqual(result.issuesPath, join(cwd, "dist", "prod", "issues.json"));
			assert.strictEqual(result.targetsPath, join(cwd, "dist", "prod", "targets.json"));
			assert.isTrue(handle.volume.has(result.targetsPath as string));
			const issues = JSON.parse(handle.volume.text(result.issuesPath) ?? "") as { buildOk: boolean; target: string };
			assert.strictEqual(issues.buildOk, true);
			assert.strictEqual(issues.target, "prod");
		}),
	);
});

describe("Bundler.build reporting", () => {
	const recording = (o: BuildTargetGroupsOptions): void => {
		const id = o.groups[0]?.id ?? "npm";
		o.collector?.registerGroup(id, ["index"]);
		o.collector?.recordEmitted(id, "js", EmittedFile.make({ path: "index.js", bytes: 60 }));
		o.collector?.recordPassTiming(id, "js", 10);
	};

	it.effect("answers the collector's report on success", () =>
		Effect.gen(function* () {
			const h = harness({ seams: { buildTargetGroups: async (o) => recording(o) } });
			const result = yield* buildIn(h.options);
			assert.strictEqual(result.report.package, "base");
			assert.strictEqual(result.report.targetGroups[0]?.passes[0]?.files[0]?.path, "index.js");
		}),
	);

	it.effect("writes issues once, stamped buildOk true, on success", () =>
		Effect.gen(function* () {
			const h = harness({});
			const result = yield* buildIn(h.options);
			assert.strictEqual(h.issues.length, 1);
			assert.strictEqual(h.issues[0]?.target, "prod");
			assert.strictEqual(h.issues[0]?.buildOk, true);
			assert.isFalse("failure" in (h.issues[0] as object));
			assert.strictEqual(result.issuesPath, "/abs/pkg/dist/prod/issues.json");
		}),
	);

	it.effect("still writes issues when the build throws, and fails carrying the snapshot", () =>
		Effect.gen(function* () {
			const boom = new Error("boom");
			const h = harness({
				seams: {
					buildTargetGroups: async (o) => {
						recording(o);
						o.collector?.recordError("npm", { source: "tsdown", level: "error", text: "kaboom" });
						throw boom;
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "js");
			assert.strictEqual(error.message, "boom");
			assert.strictEqual(error.cause, boom);
			assert.strictEqual(error.report.targetGroups[0]?.errors[0]?.text, "kaboom");
			assert.strictEqual(h.issues.length, 1);
			assert.strictEqual(h.issues[0]?.buildOk, false);
			assert.deepStrictEqual(h.issues[0]?.failure, { name: "Error", message: "boom" });
			assert.strictEqual(h.bindings.length, 0, "a failed build must not leave a targets.json for the release action");
			assert.strictEqual(h.issues[0]?.reports[0]?.targetGroups[0]?.errors[0]?.text, "kaboom");
		}),
	);

	it.effect("writes issues stamped buildOk false when validation fails before the build", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: {
					name: "pkg",
					version: "1.0.0",
					exports: { ".": "./src/index.ts" },
					publishConfig: { targets: { a: { from: "nope", registry: "https://r" } } },
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.strictEqual(error._tag, "BuildConfigError");
			assert.strictEqual(h.issues.length, 1);
			assert.strictEqual(h.issues[0]?.buildOk, false);
			assert.strictEqual(h.issues[0]?.failure?.name, "BuildConfigError");
			assert.match(h.issues[0]?.failure?.message ?? "", /Config validation failed/);
		}),
	);

	it.effect("names the package in the failure report even when setup fails before a group exists", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					writeTsconfig: () => {
						throw new Error("read-only tmp");
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "validate");
			assert.strictEqual(error.report.package, "base");
			assert.deepStrictEqual(error.report.targetGroups, []);
		}),
	);

	it.effect("does not let a failed issues write change a successful build", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					writeIssues: () => {
						throw new Error("read-only dist");
					},
				},
			});
			const result = yield* buildIn(h.options);
			assert.strictEqual(result.issuesPath, "/abs/pkg/dist/prod/issues.json");
		}),
	);

	it.effect("does not let a failed issues write mask the build's own failure", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					buildTargetGroups: async () => {
						throw new Error("boom");
					},
					writeIssues: () => {
						throw new Error("read-only dist");
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.message, "boom");
		}),
	);

	it.effect("reads a non-Error throw through the guarded cause walk", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					buildTargetGroups: async () => {
						throw "a string";
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.message, "a string");
			assert.deepStrictEqual(h.issues[0]?.failure, { message: "a string" });
		}),
	);
});

describe("Bundler.build failure phases", () => {
	// Runs the real pass sequencing over a fake tsdown, so the phase comes from the real onPass wiring.
	const failingPass = (fails: (config: Record<string, unknown>) => boolean): Partial<BundlerSeams> => ({
		buildTargetGroups: (o) =>
			realBuildTargetGroups({
				...o,
				build: async (config) => {
					if (fails(config)) throw new Error("tsdown failed");
				},
			}),
	});

	it.effect("names the js pass", () =>
		Effect.gen(function* () {
			const h = harness({ seams: failingPass((c) => c.dts === false), options: { cwd: makeTmp() } });
			const error = yield* Effect.flip(buildIn(h.options, onDisk));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "js");
		}),
	);

	it.effect("names the dts pass", () =>
		Effect.gen(function* () {
			const h = harness({ seams: failingPass((c) => c.dts !== false), options: { cwd: makeTmp() } });
			const error = yield* Effect.flip(buildIn(h.options, onDisk));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "dts");
		}),
	);

	it.effect("names the manifest phase for a targets.json write failure", () =>
		Effect.gen(function* () {
			const h = harness({
				seams: {
					writeTargetsBinding: () => {
						throw new Error("disk full");
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "manifest");
		}),
	);
});

describe("Bundler.build meta pass", () => {
	it.effect("hands the meta pass its facts, with ci as an input", () =>
		Effect.gen(function* () {
			const bundle = undefined;
			const h = harness({ config: { meta: {} }, options: { ci: true, bundle } });
			yield* buildIn(h.options);
			assert.strictEqual(h.metas.length, 1);
			const meta = h.metas[0] as RunMetaPassOptions;
			assert.strictEqual(meta.ci, true);
			assert.strictEqual(meta.packageName, "base");
			assert.strictEqual(meta.tsconfigPath, "/fake/tsconfig.json");
			assert.deepStrictEqual(meta.groups, [{ id: "npm", name: "base" }]);
			assert.deepStrictEqual(meta.entries, { index: "./src/index.ts" });
			assert.strictEqual(meta.meta.optimistic, false);
			assert.deepStrictEqual(
				meta.targets?.map((t) => t.group),
				["npm"],
			);
		}),
	);

	it.effect("runs for a config that never mentions meta", () =>
		Effect.gen(function* () {
			const h = harness({ options: { config: decodeConfig({}) } });
			yield* buildIn(h.options);
			assert.strictEqual(h.metas.length, 1);
		}),
	);

	it.effect("runs for an exe package that also has JS entries, after the binding", () =>
		Effect.gen(function* () {
			let bindingsAtMeta = -1;
			const bindings: string[] = [];
			const h = harness({
				pkg: {
					name: "m",
					version: "1.0.0",
					os: ["darwin"],
					cpu: ["arm64"],
					exports: { ".": "./src/index.ts", "./bin": "./src/bin.ts" },
				},
				config: { meta: {}, exe: { fileName: "m" } },
				options: { noExe: true },
				seams: {
					writeTargetsBinding: () => {
						bindings.push("written");
						return "/abs/pkg/dist/prod/targets.json";
					},
					runMetaPass: async () => {
						bindingsAtMeta = bindings.length;
					},
				},
			});
			yield* buildIn(h.options);
			assert.strictEqual(bindingsAtMeta, 1);
		}),
	);

	it.effect("forwards the generateMeta and resolveNextVersions seams only when set", () =>
		Effect.gen(function* () {
			const generateMeta = async () => ({ apiJsonPath: "x", apiJsonFilename: "x" });
			const resolveNextVersions = async () => ({ versions: new Map<string, string>() });
			const set = harness({ config: { meta: {} }, seams: { generateMeta, resolveNextVersions } });
			yield* buildIn(set.options);
			assert.strictEqual(set.metas[0]?.generateMeta, generateMeta);
			assert.strictEqual(set.metas[0]?.resolveNextVersions, resolveNextVersions);
			const unset = harness({ config: { meta: {} } });
			yield* buildIn(unset.options);
			assert.isFalse("generateMeta" in (unset.metas[0] as object));
			assert.isFalse("resolveNextVersions" in (unset.metas[0] as object));
		}),
	);

	it.effect("skips it for meta false, for emitDts false, and for an exe-only package", () =>
		Effect.gen(function* () {
			const off = harness({ config: { meta: false } });
			yield* buildIn(off.options);
			assert.strictEqual(off.metas.length, 0);
			const noDts = harness({ config: { meta: {}, emitDts: false } });
			yield* buildIn(noDts.options);
			assert.strictEqual(noDts.metas.length, 0);
			const exeOnly = harness({
				pkg: { name: "t", version: "1.0.0", exports: { ".": "./src/bin.ts" }, os: ["darwin"], cpu: ["arm64"] },
				config: { meta: {}, exe: { fileName: "t" } },
				options: { cwd: makeTmp(), noExe: true },
			});
			yield* buildIn(exeOnly.options);
			assert.strictEqual(exeOnly.metas.length, 0);
		}),
	);

	it.effect("names the meta phase and still writes issues when the meta pass throws", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { meta: {} },
				seams: {
					runMetaPass: async () => {
						throw new Error("api extractor blew up");
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "meta");
			assert.strictEqual(h.issues[0]?.buildOk, false);
			assert.strictEqual(h.issues[0]?.failure?.message, "api extractor blew up");
		}),
	);

	it.effect("hands the meta pass the decoded bundle table", () =>
		Effect.gen(function* () {
			const bundle = Schema.decodeUnknownSync(BundleConfig)({ tagline: "Every shape", registries: false });
			const h = harness({ config: { meta: {} }, options: { bundle } });
			yield* buildIn(h.options);
			assert.deepStrictEqual(h.metas[0]?.meta.bundle, { tagline: "Every shape", registries: false });
		}),
	);

	// The real meta pass over an injected API Extractor run, from the upstream run-meta cases.
	const overRealPass = (input: Parameters<typeof harness>[0]) => {
		const generated: GenerateMetaOptions[] = [];
		const nextVersionReads: string[] = [];
		const h = harness({
			...input,
			seams: {
				generateMeta: async (o) => {
					generated.push(o);
					return { apiJsonPath: "x", apiJsonFilename: "x" };
				},
				resolveNextVersions: async (cwd) => {
					nextVersionReads.push(cwd);
					return { versions: new Map([["base", "1.0.0"]]) };
				},
				...input.seams,
			},
		});
		const { runMetaPass: _real, ...seams } = h.options.seams ?? {};
		return { options: { ...h.options, seams }, h, generated, nextVersionReads };
	};
	const targeted = (targets: unknown): BundlerPackageJson => ({
		name: "base",
		version: "1.0.0",
		exports: { ".": "./src/index.ts" },
		publishConfig: { targets },
	});

	it.effect("reaches the real pass by default, and calls generateMeta once for a config that never mentions meta", () =>
		Effect.gen(function* () {
			const run = overRealPass({ options: { config: decodeConfig({}) } });
			yield* buildIn(run.options);
			assert.strictEqual(run.generated.length, 1);
			assert.strictEqual(run.generated[0]?.dtsDir, "/abs/pkg/dist/prod/npm/pkg");
			assert.strictEqual(run.generated[0]?.aeInputDir, "/abs/pkg/dist/prod/npm/declarations");
		}),
	);

	it.effect("runs generateMeta once per prod group", () =>
		Effect.gen(function* () {
			const run = overRealPass({ pkg: targeted({ npm: true, github: "@scope/base-gh" }), config: { meta: {} } });
			yield* buildIn(run.options);
			assert.deepStrictEqual(run.generated.map((g) => g.outMetaDir).sort(), [
				"/abs/pkg/dist/prod/github/meta",
				"/abs/pkg/dist/prod/npm/meta",
			]);
		}),
	);

	it.effect("builds the meta of a group not named after the package", () =>
		Effect.gen(function* () {
			const run = overRealPass({ pkg: targeted({ github: "@scope/x" }), config: { meta: {} } });
			yield* buildIn(run.options);
			assert.strictEqual(run.generated.length, 1);
			assert.include(run.generated[0]?.dtsDir ?? "", "github");
		}),
	);

	it.effect("rewrites versions when optimistic is on", () =>
		Effect.gen(function* () {
			const run = overRealPass({ config: { meta: { optimistic: true } }, options: { ci: true } });
			yield* buildIn(run.options);
			assert.deepStrictEqual(run.nextVersionReads, ["/abs/pkg"]);
			assert.strictEqual(run.generated[0]?.manifestTransform?.({ name: "base", version: "0.0.0" }).version, "1.0.0");
		}),
	);

	it.effect("reads next versions for the local manifest alone when optimistic is off", () =>
		Effect.gen(function* () {
			const config = { meta: { optimistic: false } };
			const local = overRealPass({ config, options: { ci: false } });
			yield* buildIn(local.options);
			assert.deepStrictEqual(local.nextVersionReads, ["/abs/pkg"]);
			// The model then takes no next version, and not the manifest's marked one either.
			assert.deepStrictEqual(local.generated[0]?.manifestTransform?.({ version: "1.2.3+next.1.0.0" }), {
				version: "1.2.3",
			});
			const ci = overRealPass({ config, options: { ci: true } });
			yield* buildIn(ci.options);
			assert.deepStrictEqual(ci.nextVersionReads, []);
		}),
	);

	// Whichever way the process environment says, because `ci` is the only input: a CI-set environment would pass the
	// first case for the wrong reason, and an unset one the second.
	it.effect("resolves an auto optimistic setting from the ci option, never the environment", () =>
		Effect.gen(function* () {
			vi.stubEnv("CI", "true");
			const local = overRealPass({ config: { meta: {} }, options: { ci: false } });
			yield* buildIn(local.options);
			// Once for the emitted manifest, once for the model.
			assert.deepStrictEqual(local.nextVersionReads, ["/abs/pkg", "/abs/pkg"]);
			assert.isDefined(local.generated[0]?.manifestTransform);
			vi.stubEnv("CI", undefined);
			vi.stubEnv("GITHUB_ACTIONS", undefined);
			const ci = overRealPass({ config: { meta: {} }, options: { ci: true } });
			yield* buildIn(ci.options);
			assert.deepStrictEqual(ci.nextVersionReads, []);
			assert.isUndefined(ci.generated[0]?.manifestTransform);
		}),
	);

	it.effect("forwards ci to the API Extractor run", () =>
		Effect.gen(function* () {
			const run = overRealPass({ config: { meta: {} }, options: { ci: true } });
			yield* buildIn(run.options);
			assert.strictEqual(run.generated[0]?.ci, true);
		}),
	);

	it.effect("resolves the renderer a bundle table names, and hands the pass its generator", () =>
		Effect.gen(function* () {
			const bundle = Schema.decodeUnknownSync(BundleConfig)({ openGraph: { generate: "satori" } });
			const h = harness({ config: { meta: {} }, options: { bundle }, seams: { importOgPeer: async () => ({}) } });
			yield* buildIn(h.options);
			assert.isFunction(h.metas[0]?.meta.bundle?.openGraph?.generate);
		}),
	);

	it.effect("names both peers in issues.json and fails phase meta when a renderer's peer is absent", () =>
		Effect.gen(function* () {
			const bundle = Schema.decodeUnknownSync(BundleConfig)({ openGraph: { generate: "satori" } });
			const h = harness({
				config: { meta: {} },
				options: { bundle },
				seams: {
					importOgPeer: async (specifier) => {
						if (specifier === "@resvg/resvg-js") {
							throw Object.assign(new Error(`Cannot find package '${specifier}'`), { code: "ERR_MODULE_NOT_FOUND" });
						}
					},
				},
			});
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BundlerError);
			assert.strictEqual(error.phase, "meta");
			assert.match(error.message, /satori and @resvg\/resvg-js/);
			assert.strictEqual(h.metas.length, 0);
			const recorded = h.issues[0]?.reports[0]?.targetGroups.flatMap((group) => group.errors) ?? [];
			assert.strictEqual(recorded[0]?.code, "og-generate-failed");
		}),
	);

	it.effect("does not touch the renderer's peers for a table that asks for no image", () =>
		Effect.gen(function* () {
			const bundle = Schema.decodeUnknownSync(BundleConfig)({ tagline: "t" });
			const imported: string[] = [];
			const h = harness({
				config: { meta: {} },
				options: { bundle },
				seams: {
					importOgPeer: async (specifier) => {
						imported.push(specifier);
					},
				},
			});
			yield* buildIn(h.options);
			assert.deepStrictEqual(imported, []);
		}),
	);

	it.effect("strips declaration maps from the published dirs after the meta pass read them", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const map = join(cwd, "dist", "prod", "npm", "pkg", "index.d.ts.map");
			handle.write(map, "{}");
			let presentDuringMeta = false;
			const h = harness({
				config: { meta: {} },
				options: { cwd },
				seams: {
					runMetaPass: async () => {
						presentDuringMeta = handle.volume.has(map);
					},
				},
			});
			yield* buildIn(h.options, handle.layer);
			assert.isTrue(presentDuringMeta);
			assert.isFalse(handle.volume.has(map));
		}),
	);
});

describe("Bundler.build exe", () => {
	const exePkg = (): BundlerPackageJson => ({
		name: "p",
		version: "1.0.0",
		type: "module",
		os: ["darwin"],
		cpu: ["arm64"],
		exports: { ".": "./src/bin.ts", "./package.json": "./package.json" },
		devDependencies: { typescript: "7.0.0" },
		scripts: { build: "x" },
	});
	const readManifest = (handle: MemoryFileSystemHandle, cwd: string): Record<string, unknown> =>
		JSON.parse(handle.volume.text(join(cwd, "dist", "prod", "npm", "pkg", "package.json")) ?? "");

	it.effect("programs the manifest of an exe-only package and compiles into pkg/bin", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const h = harness({ pkg: exePkg(), config: { exe: { fileName: "p" } }, options: { cwd } });
			yield* buildIn(h.options, handle.layer);
			assert.strictEqual(h.builds.length, 0);
			assert.strictEqual(h.exes.length, 1);
			assert.strictEqual(h.exes[0]?.outDir, join(cwd, "dist", "prod", "npm", "pkg", "bin"));
			assert.strictEqual(h.exes[0]?.groupId, "npm");
			assert.strictEqual(h.exes[0]?.specs[0]?.targets[0]?.platform, "darwin");
			const manifest = readManifest(handle, cwd);
			assert.strictEqual((manifest.exports as Record<string, unknown>)["."], "./bin/p-darwin-arm64");
			assert.deepStrictEqual(manifest.files, ["bin/p-darwin-arm64"]);
		}),
	);

	it.effect("marks a bumped exe-only package's manifest with the next version, and not under CI", () =>
		Effect.gen(function* () {
			const pkg = exePkg();
			const versions = new Map([[String(pkg.name), "9.0.0"]]);
			const versionOf = (ci: boolean) =>
				Effect.gen(function* () {
					const { handle, cwd } = volume();
					const h = harness({
						pkg,
						config: { exe: { fileName: "p" } },
						options: { cwd, noExe: true, ci },
						seams: { resolveNextVersions: async () => ({ versions }) },
					});
					yield* buildIn(h.options, handle.layer);
					return readManifest(handle, cwd).version;
				});
			assert.strictEqual(yield* versionOf(true), pkg.version);
			assert.strictEqual(yield* versionOf(false), `${pkg.version}+next.9.0.0`);
		}),
	);

	it.effect("skips the compile with noExe but still programs the manifest", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const h = harness({ pkg: exePkg(), config: { exe: { fileName: "p" } }, options: { cwd, noExe: true } });
			yield* buildIn(h.options, handle.layer);
			assert.strictEqual(h.exes.length, 0);
			// The binary the build skipped is not reported as an export target with nothing behind it.
			assert.deepStrictEqual(
				h.issues[0]?.reports[0]?.targetGroups.flatMap((group) => group.warnings.map((w) => w.code)),
				[],
			);
			const manifest = readManifest(handle, cwd);
			assert.strictEqual((manifest.exports as Record<string, unknown>)["."], "./bin/p-darwin-arm64");
			assert.deepStrictEqual(manifest.files, ["bin/p-darwin-arm64"]);
		}),
	);

	it.effect("strips the standalone manifest as the JS pass would, always", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const h = harness({ pkg: exePkg(), config: { exe: { fileName: "p" } }, options: { cwd, noExe: true } });
			yield* buildIn(h.options, handle.layer);
			const manifest = readManifest(handle, cwd);
			assert.isFalse("devDependencies" in manifest);
			assert.isFalse("scripts" in manifest);
			assert.strictEqual(manifest.name, "p");
		}),
	);

	it.effect("rewrites the exe entry and runs the library build for a mixed package", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: { ...exePkg(), exports: { ".": "./src/index.ts", "./bin": "./src/bin.ts" } },
				config: { exe: { fileName: "p" } },
				options: { noExe: true },
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.deepStrictEqual(build.entry, { index: "./src/index.ts" });
			assert.deepStrictEqual(build.exeRewrite, { source: "./src/bin.ts", fileName: "p-darwin-arm64", dir: "bin" });
		}),
	);
});

describe("Bundler.build resolves from options.cwd, never the process directory", () => {
	// A workspace whose catalog and sibling exist nowhere else: resolved from the process directory (this repo), neither
	// specifier has an answer, so the build fails rather than emitting these versions.
	const makeWorkspace = (): { readonly root: string; readonly cwd: string; readonly pkg: BundlerPackageJson } => {
		const root = makeTmp();
		writeFileSync(
			join(root, "pnpm-workspace.yaml"),
			"packages:\n  - packages/*\ncatalog:\n  only-in-this-workspace: 1.2.3\n",
		);
		writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", version: "0.0.0", private: true }));
		const sibling = join(root, "packages", "sibling-only-here");
		mkdirSync(sibling, { recursive: true });
		writeFileSync(join(sibling, "package.json"), JSON.stringify({ name: "sibling-only-here", version: "4.5.6" }));
		const cwd = join(root, "packages", "subject");
		mkdirSync(cwd, { recursive: true });
		return {
			root,
			cwd,
			pkg: {
				name: "subject",
				version: "1.0.0",
				os: ["darwin"],
				cpu: ["arm64"],
				exports: { ".": "./src/bin.ts" },
				dependencies: { "only-in-this-workspace": "catalog:", "sibling-only-here": "workspace:^" },
			},
		};
	};
	const resolved = { "only-in-this-workspace": "1.2.3", "sibling-only-here": "^4.5.6" };

	it.effect("for the standalone manifest of an exe-only package", () =>
		Effect.gen(function* () {
			const { cwd, pkg } = makeWorkspace();
			assert.notStrictEqual(process.cwd(), cwd);
			const h = harness({ pkg, config: { exe: { fileName: "subject" } }, options: { cwd, noExe: true } });
			yield* buildIn(h.options, onDisk);
			const manifest = JSON.parse(readFileSync(join(cwd, "dist", "prod", "npm", "pkg", "package.json"), "utf-8"));
			assert.deepStrictEqual(manifest.dependencies, resolved);
		}),
	);

	it.effect("for the manifest the JS pass emits", () =>
		Effect.gen(function* () {
			const { cwd, pkg } = makeWorkspace();
			writeFileSync(join(cwd, "package.json"), JSON.stringify(pkg));
			const emitted: Array<Record<string, unknown>> = [];
			const h = harness({
				pkg,
				options: { cwd },
				seams: {
					buildTargetGroups: (o) =>
						realBuildTargetGroups({
							...o,
							build: async (config) => {
								const plugins = config.plugins as ReadonlyArray<{ name: string; generateBundle?: () => Promise<void> }>;
								await plugins
									.find((plugin) => plugin.name === "savvy:emit-manifest")
									?.generateBundle?.call({
										emitFile: (file: { fileName: string; source: string }) => {
											if (file.fileName === "package.json") emitted.push(JSON.parse(file.source));
										},
									} as never);
							},
						}),
				},
			});
			yield* buildIn(h.options, onDisk);
			assert.deepStrictEqual(emitted[0]?.dependencies, resolved);
		}),
	);
});

describe("Bundler.build manifest set and the built condition", () => {
	it.effect("renames every group, the binding and the API model through set.name, keeping a target's own name", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { meta: {}, manifest: { set: { name: "@modules/versioned", description: "v1" } } },
				pkg: {
					name: "@modules/versioned-v1",
					version: "1.0.0",
					exports: { ".": "./src/index.ts" },
					publishConfig: { targets: { npm: true, mirror: { registry: "https://r", name: "@other/versioned" } } },
				},
			});
			yield* buildIn(h.options);
			const build = firstBuild(h.builds);
			assert.deepStrictEqual(build.groups, [
				{ id: "npm", name: "@modules/versioned" },
				{ id: "mirror", name: "@other/versioned" },
			]);
			assert.deepStrictEqual(build.set, { name: "@modules/versioned", description: "v1" });
			assert.strictEqual(h.metas[0]?.packageName, "@modules/versioned");
		}),
	);

	it.effect("forward-looks the renamed package's own version from its source name", () =>
		Effect.gen(function* () {
			const h = harness({
				config: { meta: {}, manifest: { set: { name: "@modules/versioned" } } },
				pkg: { name: "@modules/versioned-v1", version: "1.0.0", exports: { ".": "./src/index.ts" } },
				seams: {
					resolveNextVersions: async () => ({ versions: new Map([["@modules/versioned-v1", "1.1.0"]]) }),
				},
			});
			yield* buildIn(h.options);
			const resolve = h.metas[0]?.resolveNextVersions;
			if (resolve === undefined) return assert.fail("the meta pass got no next-version read");
			const { versions } = yield* Effect.promise(() => resolve("/abs/pkg"));
			assert.strictEqual(versions.get("@modules/versioned"), "1.1.0");
			assert.strictEqual(versions.get("@modules/versioned-v1"), "1.1.0");
		}),
	);

	it.effect("reads no next version under CI, and hands a local build the marked one beside the plain one", () =>
		Effect.gen(function* () {
			const reads: Array<string> = [];
			const resolveNextVersions = async (cwd: string) => {
				reads.push(cwd);
				return { versions: new Map([["base", "1.3.0"]]) };
			};
			const ci = harness({ options: { ci: true }, seams: { resolveNextVersions } });
			yield* buildIn(ci.options);
			assert.deepStrictEqual(reads, []);
			assert.isFalse("manifestVersion" in firstBuild(ci.builds));
			const local = harness({ config: { meta: {} }, seams: { resolveNextVersions } });
			yield* buildIn(local.options);
			assert.deepStrictEqual(reads, ["/abs/pkg"]);
			assert.deepInclude(firstBuild(local.builds), { version: "1.2.3", manifestVersion: "1.2.3+next.1.3.0" });
			assert.strictEqual(local.metas[0]?.version, "1.2.3");
		}),
	);

	it.effect("warns, and marks nothing, when changesets would skip a private package that publishes", () =>
		Effect.gen(function* () {
			const run = (publishConfig: unknown, options: Partial<BundlerBuildOptions> = {}) =>
				Effect.gen(function* () {
					const h = harness({
						pkg: { name: "base", version: "1.2.3", private: true, exports: { ".": "./src/index.ts" }, publishConfig },
						options,
						seams: {
							resolveNextVersions: async () => ({
								versions: new Map([["base", "1.2.3"]]),
								heldPrivate: new Map([["base", "1.3.0"]]),
							}),
						},
					});
					const { report } = yield* buildIn(h.options);
					assert.isFalse("manifestVersion" in firstBuild(h.builds));
					assert.isTrue(h.issues[0]?.buildOk);
					return report.targetGroups.flatMap((group) => group.warnings);
				});
			const [warning, ...others] = yield* run({ access: "public" });
			assert.deepStrictEqual(others, []);
			assert.deepInclude(warning, { source: "config", level: "warn", code: "changeset-private-package" });
			assert.isUndefined(warning?.ciFatal);
			assert.include(warning?.text, '"privatePackages.version"');
			assert.include(warning?.text, "1.3.0");
			// A package that does not publish, and a CI build, which marks nothing anyway, hear nothing.
			assert.deepStrictEqual(yield* run({ access: "restricted" }), []);
			assert.deepStrictEqual(yield* run(undefined), []);
			assert.deepStrictEqual(yield* run({ access: "public" }, { ci: true }), []);
		}),
	);

	it.effect("passes no set when none is written, so the manifest takes the default path", () =>
		Effect.gen(function* () {
			const h = harness({});
			yield* buildIn(h.options);
			assert.isUndefined(firstBuild(h.builds).set);
		}),
	);

	it.effect("refuses set.version before any pass", () =>
		Effect.gen(function* () {
			const h = harness({ config: { manifest: { set: { version: "9.9.9" } } } });
			const error = yield* Effect.flip(buildIn(h.options));
			assert.instanceOf(error, BuildConfigError);
			assert.strictEqual((error as BuildConfigError).path, "manifest.set.version");
			assert.strictEqual(h.builds.length, 0);
		}),
	);

	it.effect("builds from the source behind the built condition, and refuses one placed where Node skips it", () =>
		Effect.gen(function* () {
			const h = harness({
				pkg: {
					name: "lib",
					version: "1.0.0",
					exports: { ".": { "effected-built": "./dist/prod/npm/pkg/index.js", default: "./src/index.ts" } },
				},
			});
			yield* buildIn(h.options);
			assert.deepStrictEqual(firstBuild(h.builds).entry, { index: "./src/index.ts" });

			const misplaced = harness({
				pkg: {
					name: "lib",
					version: "1.0.0",
					exports: { ".": { default: "./src/index.ts", "effected-built": "./dist/prod/npm/pkg/index.js" } },
				},
			});
			const error = yield* Effect.flip(buildIn(misplaced.options));
			assert.instanceOf(error, BuildConfigError);
			assert.strictEqual((error as BuildConfigError).path, 'exports.".".effected-built');
			assert.strictEqual(misplaced.builds.length, 0);
		}),
	);

	it.effect("warns when a built-condition target is not the file the build emitted for its export", () =>
		Effect.gen(function* () {
			const { handle, cwd } = volume();
			const pkgDir = join(cwd, "dist", "prod", "npm", "pkg");
			handle.write(join(pkgDir, "index.js"), "");
			handle.write(join(pkgDir, "package.json"), JSON.stringify({ exports: { ".": { import: "./index.js" } } }));
			const warningsOf = (h: ReturnType<typeof harness>) =>
				h.issues[0]?.reports[0]?.targetGroups.flatMap((group) => group.warnings) ?? [];
			const withTarget = (target: string) =>
				harness({
					options: { cwd },
					pkg: {
						name: "lib",
						version: "1.0.0",
						exports: { ".": { "effected-built": target, default: "./src/index.ts" } },
					},
					seams: {
						buildTargetGroups: async (o) => {
							o.collector?.registerGroup("npm", []);
						},
					},
				});

			const matched = withTarget("./dist/prod/npm/pkg/index.js");
			yield* buildIn(matched.options, handle.layer);
			assert.deepStrictEqual(warningsOf(matched), []);

			const stale = withTarget("./dist/prod/npm/pkg/lib.js");
			yield* buildIn(stale.options, handle.layer);
			const warning = warningsOf(stale)[0];
			assert.strictEqual(warning?.code, "exports-built-condition-unmatched");
			assert.include(warning?.text ?? "", 'Write "./dist/prod/npm/pkg/index.js"');
			assert.strictEqual(stale.issues[0]?.buildOk, true);
		}),
	);
});
