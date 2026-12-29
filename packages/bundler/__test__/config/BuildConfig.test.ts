import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Schema, SchemaIssue } from "effect";
import {
	BuildConfigError,
	Bundler,
	CopyEntry,
	EffectedConfig,
	MetaConfig,
	PackageBuildConfig,
	PackageConfig,
} from "../../src/index.js";

const decode = (document: unknown) =>
	Schema.decodeUnknownEffect(EffectedConfig)(document, { onExcessProperty: "error", errors: "all" });

const buildOf = (build: unknown) =>
	decode({ package: { build } }).pipe(
		Effect.flatMap((config) =>
			config.package === undefined ? Effect.die("the package table was dropped") : Effect.succeed(config.package.build),
		),
	);

const failedPaths = (document: unknown) =>
	decode(document).pipe(
		Effect.flip,
		Effect.map((error) => SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues.map((issue) => issue.path)),
	);

describe("EffectedConfig", () => {
	it.effect("decodes an empty document to no tables at all", () =>
		Effect.gen(function* () {
			const config = yield* decode({});
			assert.instanceOf(config, EffectedConfig);
			assert.isUndefined(config.package);
			assert.isUndefined(config.action);
		}),
	);

	it.effect("decodes an empty package table to every default", () =>
		Effect.gen(function* () {
			const config = yield* decode({ package: {} });
			assert.instanceOf(config.package, PackageConfig);
			assert.isUndefined(config.package?.bundle);
			const build = config.package?.build;
			assert.instanceOf(build, PackageBuildConfig);
			assert.deepStrictEqual(build?.format, ["esm"]);
			assert.deepStrictEqual(build?.externals, []);
			assert.deepStrictEqual(build?.bundle, []);
			assert.deepStrictEqual(build?.bundledPackages, []);
			assert.deepStrictEqual(build?.dtsExternals, []);
			assert.strictEqual(build?.bundleNodeModules, false);
			assert.strictEqual(build?.minify, false);
			assert.strictEqual(build?.emitDts, true);
			assert.deepStrictEqual(build?.define, {});
			assert.deepStrictEqual(build?.plugins, []);
			assert.deepStrictEqual(build?.overrides, []);
			assert.deepStrictEqual(build?.looseFiles, {});
			assert.deepStrictEqual(build?.copy, []);
			assert.isUndefined(build?.jsx);
			assert.deepStrictEqual(build?.manifest.drop, []);
			assert.isUndefined(build?.exe);
			const meta = build?.meta;
			assert.instanceOf(meta, MetaConfig);
			if (meta instanceof MetaConfig) {
				assert.strictEqual(meta.optimistic, "auto");
				assert.deepStrictEqual(meta.tsdoc.tagDefinitions, []);
				assert.deepStrictEqual(
					meta.tsdoc.suppressWarnings.map((rule) => ({ messageId: rule.messageId, pattern: rule.pattern })),
					[{ messageId: "ae-forgotten-export", pattern: "_base" }],
				);
			}
		}),
	);

	it.effect("names the old formats misspelling by its full path", () =>
		Effect.gen(function* () {
			const paths = yield* failedPaths({ package: { build: { formats: ["esm"] } } });
			assert.deepStrictEqual(paths, [["package", "build", "formats"]]);
		}),
	);

	it.effect("rejects an unknown key at every level", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* failedPaths({ pakcage: {} }), [["pakcage"]]);
			assert.deepStrictEqual(yield* failedPaths({ package: { biuld: {} } }), [["package", "biuld"]]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { meta: { optimistc: true } } } }), [
				["package", "build", "meta", "optimistc"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { meta: { tsdoc: { suppress: [] } } } } }), [
				["package", "build", "meta", "tsdoc", "suppress"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { manifest: { keep: [] } } } }), [
				["package", "build", "manifest", "keep"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { jsx: { factory: "h" } } } }), [
				["package", "build", "jsx", "factory"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { exe: { fileName: "a", name: "b" } } } }), [
				["package", "build", "exe", "name"],
			]);
			assert.deepStrictEqual(
				yield* failedPaths({ package: { build: { overrides: [{ entries: ["."], formats: ["cjs"] }] } } }),
				[["package", "build", "overrides", 0, "formats"]],
			);
			assert.deepStrictEqual(
				yield* failedPaths({ package: { build: { looseFiles: { "a.js": { source: "a.ts", fromat: "cjs" } } } } }),
				[["package", "build", "looseFiles", "a.js", "fromat"]],
			);
			assert.deepStrictEqual(yield* failedPaths({ package: { bundle: { title: "x" } } }), [
				["package", "bundle", "title"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { bundle: { openGraph: { generator: "satori" } } } }), [
				["package", "bundle", "openGraph", "generator"],
			]);
		}),
	);

	it.effect("rejects a value outside a literal set", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { format: ["umd"] } } }), [
				["package", "build", "format", 0],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { meta: true } } }), [
				["package", "build", "meta"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { bundle: { openGraph: { generate: "canvas" } } } }), [
				["package", "bundle", "openGraph", "generate"],
			]);
		}),
	);

	it.effect("closes the action table to unknown keys", () =>
		Effect.gen(function* () {
			const paths = yield* failedPaths({ action: { anything: 1 } });
			assert.deepStrictEqual(paths, [["action", "anything"]]);
		}),
	);
});

describe("PackageBuildConfig", () => {
	it.effect("replaces the default suppressWarnings with an explicit empty list", () =>
		Effect.gen(function* () {
			const build = yield* buildOf({ meta: { tsdoc: { suppressWarnings: [] } } });
			assert.instanceOf(build.meta, MetaConfig);
			if (build.meta instanceof MetaConfig) {
				assert.deepStrictEqual(build.meta.tsdoc.suppressWarnings, []);
			}
		}),
	);

	it.effect("keeps meta false as the opt out", () =>
		Effect.gen(function* () {
			const build = yield* buildOf({ meta: false });
			assert.strictEqual(build.meta, false);
		}),
	);

	it.effect("accepts every optimistic spelling", () =>
		Effect.gen(function* () {
			for (const optimistic of ["auto", true, false] as const) {
				const build = yield* buildOf({ meta: { optimistic } });
				assert.instanceOf(build.meta, MetaConfig);
				if (build.meta instanceof MetaConfig) assert.strictEqual(build.meta.optimistic, optimistic);
			}
		}),
	);

	it.effect("accepts exe as an object and as an array", () =>
		Effect.gen(function* () {
			const one = yield* buildOf({ exe: { fileName: "tool" } });
			assert.isFalse(Array.isArray(one.exe));
			const many = yield* buildOf({
				exe: [
					{ fileName: "a", targets: [{ platform: "win", arch: "x64" }] },
					{
						fileName: "b",
						entry: "./src/b.ts",
						nodeVersion: "25.9.0",
						seaConfig: { useSnapshot: true },
					},
				],
			});
			assert.isTrue(Array.isArray(many.exe));
			assert.lengthOf(many.exe as ReadonlyArray<unknown>, 2);
		}),
	);

	it.effect("requires exe.fileName, in either shape", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { exe: {} } } }), [
				["package", "build", "exe", "fileName"],
			]);
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { exe: [{}] } } }), [
				["package", "build", "exe", 0, "fileName"],
			]);
		}),
	);

	it.effect("accepts a loose file as a path and as a spec", () =>
		Effect.gen(function* () {
			const build = yield* buildOf({
				looseFiles: { "a.mjs": "./src/a.ts", "b.js": { source: "./src/b.ts", format: "cjs" } },
			});
			assert.strictEqual(build.looseFiles["a.mjs"], "./src/a.ts");
			const spec = build.looseFiles["b.js"];
			assert.isTrue(typeof spec === "object" && spec.source === "./src/b.ts" && spec.format === "cjs");
		}),
	);

	it.effect("carries an entry override, css left open", () =>
		Effect.gen(function* () {
			const build = yield* buildOf({
				overrides: [{ entries: ["./runtime"], platform: "browser", outSubdir: "runtime", css: { inject: true } }],
			});
			const override = build.overrides[0];
			assert.deepStrictEqual(override?.entries, ["./runtime"]);
			assert.strictEqual(override?.platform, "browser");
			assert.strictEqual(override?.outSubdir, "runtime");
			assert.deepStrictEqual(override?.css, { inject: true });
			assert.isUndefined(override?.format);
		}),
	);
});

describe("BundleConfig", () => {
	it.effect("takes the satori generator as a literal and false registries", () =>
		Effect.gen(function* () {
			const config = yield* decode({
				package: {
					bundle: {
						name: "Kit",
						tagline: "t",
						description: "d",
						openGraph: {
							generate: "satori",
							cacheSalt: false,
							themeColor: "#000",
							images: [{ path: "og.png", width: 1200, height: 630 }],
						},
						registries: false,
					},
				},
			});
			const bundle = config.package?.bundle;
			assert.strictEqual(bundle?.name, "Kit");
			assert.strictEqual(bundle?.openGraph?.generate, "satori");
			assert.strictEqual(bundle?.openGraph?.cacheSalt, false);
			assert.strictEqual(bundle?.openGraph?.images?.[0]?.path, "og.png");
			assert.strictEqual(bundle?.registries, false);
		}),
	);

	it.effect("takes a registry list", () =>
		Effect.gen(function* () {
			const config = yield* decode({
				package: { bundle: { registries: [{ type: "npm", name: "npm", url: "https://npmjs.com/a" }] } },
			});
			const registries = config.package?.bundle?.registries;
			assert.isTrue(Array.isArray(registries));
		}),
	);

	it.effect("holds an image to exactly one of path and url", () =>
		Effect.gen(function* () {
			for (const image of [{}, { path: "a.png", url: "https://a.b/a.png" }]) {
				const paths = yield* failedPaths({ package: { bundle: { openGraph: { images: [image] } } } });
				assert.deepStrictEqual(paths, [["package", "bundle", "openGraph", "images", 0]]);
			}
		}),
	);
});

describe("the copy and meta.localPaths keys", () => {
	it.effect("decodes a path and an entry, and rejects a key tsdown's shape has but the data form does not", () =>
		Effect.gen(function* () {
			const config = yield* buildOf({
				copy: ["../shared/schemas", { from: ["a/*.json", "b"], to: "schemas", flatten: false }],
			});
			assert.strictEqual(config.copy[0], "../shared/schemas");
			assert.instanceOf(config.copy[1], CopyEntry);
			assert.deepStrictEqual((config.copy[1] as CopyEntry).from, ["a/*.json", "b"]);
			const failure = yield* Effect.flip(buildOf({ copy: [{ from: "x", rename: "y" }] }));
			assert.include(String(failure), "rename");
		}),
	);

	it.effect("defaults meta.localPaths to none, and keeps what a table writes", () =>
		Effect.gen(function* () {
			const empty = yield* buildOf({});
			assert.deepStrictEqual((empty.meta as MetaConfig).localPaths, []);
			const set = yield* buildOf({ meta: { localPaths: ["../../website/lib/models/pkg"] } });
			assert.deepStrictEqual((set.meta as MetaConfig).localPaths, ["../../website/lib/models/pkg"]);
		}),
	);
});

describe("the declarations key", () => {
	it.effect("declarations defaults to rollup", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* buildOf({})).declarations, "rollup");
			assert.strictEqual((yield* buildOf({ declarations: "modules" })).declarations, "modules");
			assert.deepStrictEqual(yield* failedPaths({ package: { build: { declarations: "bundled" } } }), [
				["package", "build", "declarations"],
			]);
		}),
	);

	it.effect("modules refuses bundle, bundledPackages and bundleNodeModules, in the base table and in an override", () =>
		Effect.gen(function* () {
			let passes = 0;
			const run = (build: Record<string, unknown>) =>
				Effect.flatMap(buildOf({ meta: false, ...build }), (config) =>
					Bundler.build({
						cwd: "/ws/pkg",
						config,
						bundle: undefined,
						noExe: true,
						plugins: [],
						ci: true,
						seams: {
							writeTsconfig: () => "/fake/tsconfig.json",
							readPackageJson: () => ({
								name: "base",
								version: "1.0.0",
								exports: { ".": "./src/index.ts", "./node": "./src/node.ts" },
							}),
							buildTargetGroups: async () => {
								passes += 1;
							},
						},
					}),
				).pipe(Effect.provide(MemoryFileSystem.makeSync().layer));

			for (const [key, value] of [
				["bundle", ["dep"]],
				["bundledPackages", ["dep"]],
				["bundleNodeModules", true],
			] as const) {
				const inOverride = { overrides: [{ entries: ["."] }, { entries: ["./node"], [key]: value }] };
				for (const [settings, path] of [
					[{ [key]: value }, key],
					[inOverride, `overrides[1].${key}`],
				] as const) {
					const failure = yield* Effect.flip(run({ declarations: "modules", ...settings }));
					assert.instanceOf(failure, BuildConfigError);
					assert.strictEqual(failure.path, path);
				}
			}
			assert.strictEqual(passes, 0);

			// The same settings are what a rollup build is for, and an empty one inlines nothing.
			yield* run({ bundle: ["dep"], bundledPackages: ["dep"], bundleNodeModules: true });
			yield* run({
				declarations: "modules",
				bundle: [],
				bundledPackages: [],
				bundleNodeModules: false,
				overrides: [{ entries: ["./node"], bundle: [], bundledPackages: [], bundleNodeModules: false }],
			});
			assert.strictEqual(passes, 2);
		}),
	);
});

describe("the pureCalls key", () => {
	it.effect("pureCalls defaults to false, and takes a boolean or the modules to leave out", () =>
		Effect.gen(function* () {
			assert.isFalse((yield* buildOf({})).pureCalls);
			assert.isTrue((yield* buildOf({ pureCalls: true })).pureCalls);
			assert.deepStrictEqual((yield* buildOf({ pureCalls: { exclude: ["src/Registry.ts"] } })).pureCalls, {
				exclude: ["src/Registry.ts"],
			});
			for (const pureCalls of ["yes", {}, { exclude: "src/Registry.ts" }, { exclude: [], excludes: [] }]) {
				const paths = yield* failedPaths({ package: { build: { pureCalls } } });
				assert.isAbove(paths.length, 0, JSON.stringify(pureCalls));
				for (const path of paths) assert.deepStrictEqual(path?.slice(0, 3), ["package", "build", "pureCalls"]);
			}
		}),
	);
});
