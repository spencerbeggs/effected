// Ported from savvy-web/systems packages/tsdown-plugins/__test__/meta/run-pass.test.ts on 2026-11-06
// memfs is POSIX on every host, so the paths the pass derives through its `Path` are joined the POSIX way.
import { join } from "node:path/posix";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect } from "effect";
import { deriveExportPaths } from "../../src/entries/export-paths.js";
import {
	BuildCollector,
	BundleManifestEmitError,
	BundleManifestSourceError,
	OgGenerateError,
} from "../../src/index.js";
import type { GenerateMetaOptions } from "../../src/meta/generate.js";
import type { RunMetaPassOptions } from "../../src/meta/run-pass.js";
import { applySubdirMetaEntries, runMetaPass } from "../../src/meta/run-pass.js";

/** Every injectable is a test double, so the pass touches no disk: an empty volume stands in for it. */
const run = (o: RunMetaPassOptions) => runMetaPass(o).pipe(Effect.provide(MemoryFileSystem.makeSync({}).layer));

describe("deriveExportPaths", () => {
	it("maps index to '.' and matches exports keys by source path", () => {
		const entries = { index: "./src/index.ts", sub: "./src/sub.ts" };
		const exportsMap = { ".": "./src/index.ts", "./sub": "./src/sub.ts" };
		assert.deepStrictEqual(deriveExportPaths(entries, exportsMap), { index: ".", sub: "./sub" });
	});
	it("falls back to ./<name> when no exports map", () => {
		assert.deepStrictEqual(deriveExportPaths({ index: "./src/index.ts", foo: "./src/foo.ts" }, undefined), {
			index: ".",
			foo: "./foo",
		});
	});
});

describe("applySubdirMetaEntries", () => {
	it("remaps the flattened entry's dts basename to <subdir>/index and sets its export path", () => {
		const dtsBasenames = { "changesets-markdownlint": "changesets-markdownlint" };
		const exportPaths: Record<string, string> = {};
		applySubdirMetaEntries(
			[{ entries: ["./changesets/markdownlint"], outSubdir: "changesets/markdownlint" }],
			dtsBasenames,
			exportPaths,
		);
		assert.strictEqual(dtsBasenames["changesets-markdownlint"], "changesets/markdownlint/index");
		assert.strictEqual(exportPaths["changesets-markdownlint"], "./changesets/markdownlint");
	});
	it("is a no-op when overrides is undefined", () => {
		const dts = { index: "index" };
		applySubdirMetaEntries(undefined, dts, {});
		assert.deepStrictEqual(dts, { index: "index" });
	});
});

describe("runMetaPass", () => {
	it.effect("calls generateMeta once per group with derived exportPaths and bin/ excluded", () =>
		Effect.gen(function* () {
			const cwd = "/pkg";
			const calls: Array<{
				outMetaDir: string;
				entries: Record<string, string>;
				exportPaths: Record<string, string>;
				dtsDir: string;
				aeInputDir: string | undefined;
				modelEntries: ReadonlyArray<string> | undefined;
			}> = [];
			const collector = new BuildCollector();
			yield* run({
				cwd,
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [{ id: "npm", name: "@scope/pkg" }],
				entries: { index: "./src/index.ts", "bin/cli": "./src/bin/cli.ts" },
				exportsMap: { ".": "./src/index.ts" },
				meta: {},
				collector,
				ci: false,
				generateMeta: async (opts) => {
					calls.push({
						outMetaDir: opts.outMetaDir,
						entries: opts.entries,
						exportPaths: opts.exportPaths,
						dtsDir: opts.dtsDir,
						aeInputDir: opts.aeInputDir,
						modelEntries: opts.modelEntries,
					});
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			});
			assert.strictEqual(calls.length, 1);
			assert.deepStrictEqual(calls[0]?.entries, { index: "index" }); // bin/cli excluded
			assert.deepStrictEqual(calls[0]?.exportPaths, { index: "." });
			assert.include(calls[0]?.outMetaDir, "/pkg/dist/prod/npm/meta");
			assert.strictEqual(calls[0]?.dtsDir, join(cwd, "dist", "prod", "npm", "pkg"));
			assert.strictEqual(calls[0]?.aeInputDir, join(cwd, "dist", "prod", "npm", "declarations"));
			// A rollup build models every entry.
			assert.isUndefined(calls[0]?.modelEntries);
		}),
	);

	it.effect("points an override partition's entries at that partition's declarations", () =>
		Effect.gen(function* () {
			const seen: Array<Readonly<Record<string, string>> | undefined> = [];
			yield* run({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [{ id: "npm", name: "@scope/pkg" }],
				entries: { index: "./src/index.ts", runtime: "./src/runtime/index.ts", "test-kit": "./src/kit.ts" },
				exportsMap: { ".": "./src/index.ts", "./runtime": "./src/runtime/index.ts", "./test/kit": "./src/kit.ts" },
				overrides: [{ entries: ["./runtime"], outSubdir: "runtime" }, { entries: ["./test/kit"] }],
				meta: {},
				collector: new BuildCollector(),
				ci: false,
				generateMeta: async (opts) => {
					seen.push(opts.aeEntryDirs);
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			});
			// The outSubdir partition already writes apart from the base, under the name its basename carries.
			assert.deepStrictEqual(seen, [{ "test-kit": "/pkg/dist/prod/npm/declarations/.partition-2" }]);
		}),
	);

	it.effect("modules mode points both inputs at pkg and names the entries to model", () =>
		Effect.gen(function* () {
			const pkg = "/pkg/dist/prod/npm/pkg";
			const handle = MemoryFileSystem.makeSync({
				[`${pkg}/index.d.ts`]: 'import * as Git_d_exports from "./Git.js";\nexport { Git_d_exports as Git };\n',
				[`${pkg}/Git.d.ts`]: "export declare const read: 1;\nexport declare const write: 1;\n",
				// An entry reached through the namespace under another file name, and one that is only part of the module.
				[`${pkg}/git-alias.d.ts`]: 'export { read, write } from "./Git.js";\n',
				[`${pkg}/node.d.ts`]: 'export { read } from "./Git.js";\n',
				[`${pkg}/runtime/index.d.ts`]: "export declare const run: 1;\n",
			});
			const seen: Array<GenerateMetaOptions> = [];
			yield* runMetaPass({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [{ id: "npm", name: "@scope/pkg" }],
				entries: {
					Git: "./src/Git.ts",
					node: "./src/node.ts",
					index: "./src/index.ts",
					"git-alias": "./src/git-alias.ts",
					runtime: "./src/runtime/index.ts",
					// No declaration file: it stays in the list, so API Extractor reports it as it does for a rollup.
					absent: "./src/absent.ts",
					"bin/cli": "./src/bin/cli.ts",
				},
				exportsMap: { ".": "./src/index.ts" },
				overrides: [{ entries: ["./runtime"], outSubdir: "runtime" }, { entries: ["./node"] }],
				declarations: "modules",
				meta: {},
				collector: new BuildCollector(),
				ci: false,
				generateMeta: async (opts) => {
					seen.push(opts);
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			}).pipe(Effect.provide(handle.layer));
			assert.strictEqual(seen.length, 1);
			assert.strictEqual(seen[0]?.dtsDir, pkg);
			assert.strictEqual(seen[0]?.aeInputDir, pkg);
			assert.isUndefined(seen[0]?.aeEntryDirs);
			assert.deepStrictEqual(seen[0]?.modelEntries, ["index", "node", "runtime", "absent"]);
			assert.strictEqual(seen[0]?.entries.runtime, "runtime/index");
		}),
	);

	it.effect("an index that namespaces an entry by the package's own name models it once", () =>
		Effect.gen(function* () {
			const pkg = "/pkg/dist/prod/npm/pkg";
			const handle = MemoryFileSystem.makeSync({
				[`${pkg}/index.d.ts`]:
					'export * as Vault from "@scope/pkg/Vault";\nexport * as Other from "@scope/other/Lock";\n',
				[`${pkg}/Vault.d.ts`]: "export declare const open: 1;\n",
				[`${pkg}/Lock.d.ts`]: "export declare const lock: 1;\n",
			});
			const seen: Array<GenerateMetaOptions> = [];
			yield* runMetaPass({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [{ id: "npm", name: "@scope/pkg" }],
				entries: { index: "./src/index.ts", Vault: "./src/Vault.ts", Lock: "./src/Lock.ts" },
				exportsMap: { ".": "./src/index.ts", "./Vault": "./src/Vault.ts", "./Lock": "./src/Lock.ts" },
				declarations: "modules",
				meta: {},
				collector: new BuildCollector(),
				ci: false,
				generateMeta: async (opts) => {
					seen.push(opts);
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			}).pipe(Effect.provide(handle.layer));
			// Another package's module of the same name is not this one.
			assert.deepStrictEqual(seen[0]?.modelEntries, ["index", "Lock"]);
			assert.deepStrictEqual(seen[0]?.ownSpecifiers, {
				"@scope/pkg": `${pkg}/index.d.ts`,
				"@scope/pkg/Vault": `${pkg}/Vault.d.ts`,
				"@scope/pkg/Lock": `${pkg}/Lock.d.ts`,
			});
		}),
	);

	const localPathsByGroup = (groups: ReadonlyArray<{ id: string; name: string }>) => {
		const seen: Record<string, ReadonlyArray<string>> = {};
		return Effect.as(
			run({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups,
				entries: { index: "./src/index.ts" },
				exportsMap: { ".": "./src/index.ts" },
				meta: { localPaths: ["../models"] },
				collector: new BuildCollector(),
				ci: false,
				generateMeta: async (opts) => {
					seen[opts.outMetaDir.split("/").at(-2) as string] = opts.localPaths;
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
				loadBundleManifestSources: async () => ({ leaf: undefined, project: undefined, discoveryFailure: undefined }),
			}),
			seen,
		);
	};

	it.effect("copies into localPaths only for the group named after the package", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* localPathsByGroup([
					{ id: "github", name: "@org/pkg" },
					{ id: "npm", name: "@scope/pkg" },
				]),
				{ github: [], npm: ["../models"] },
			);
		}),
	);

	it.effect("falls back to the first group for localPaths when none is named after the package", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* localPathsByGroup([
					{ id: "github", name: "@org/pkg" },
					{ id: "other", name: "@other/pkg" },
				]),
				{ github: ["../models"], other: [] },
			);
		}),
	);

	it.effect("loads the bundle sources once and hands each group its own targets", () =>
		Effect.gen(function* () {
			const loads: string[] = [];
			const seen: Array<{ group: string; bundle: GenerateMetaOptions["bundle"] }> = [];
			yield* run({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [
					{ id: "npm", name: "@scope/pkg" },
					{ id: "github", name: "@org/pkg" },
				],
				entries: { index: "./src/index.ts" },
				exportsMap: { ".": "./src/index.ts" },
				meta: { bundle: { name: "Configured" } },
				collector: new BuildCollector(),
				ci: false,
				targets: [
					{ group: "npm", id: "npm", registry: "https://registry.npmjs.org" },
					{ group: "github", id: "github", registry: "https://npm.pkg.github.com" },
				],
				loadBundleManifestSources: async (cwd) => {
					loads.push(cwd);
					return { leaf: { tagline: "leaf" }, project: { name: "Proj" } };
				},
				generateMeta: async (opts) => {
					seen.push({ group: opts.outMetaDir, bundle: opts.bundle });
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			});
			assert.deepStrictEqual(loads, ["/pkg"]);
			assert.deepStrictEqual(
				seen.map((s) => s.bundle),
				[
					{
						config: { name: "Configured" },
						leaf: { tagline: "leaf" },
						project: { name: "Proj" },
						targets: [{ name: "npm", registry: "https://registry.npmjs.org" }],
					},
					{
						config: { name: "Configured" },
						leaf: { tagline: "leaf" },
						project: { name: "Proj" },
						targets: [{ name: "github", registry: "https://npm.pkg.github.com" }],
					},
				],
			);
		}),
	);

	it.effect("records a workspace-discovery failure as a meta warning on every group and continues", () =>
		Effect.gen(function* () {
			const collector = new BuildCollector();
			const generated: string[] = [];
			yield* run({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [
					{ id: "npm", name: "@scope/pkg" },
					{ id: "github", name: "@org/pkg" },
				],
				entries: { index: "./src/index.ts" },
				exportsMap: { ".": "./src/index.ts" },
				meta: {},
				collector,
				ci: false,
				loadBundleManifestSources: async () => ({
					leaf: undefined,
					project: undefined,
					discoveryFailure: "missingName",
				}),
				generateMeta: async (opts) => {
					generated.push(opts.outMetaDir);
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			});
			assert.strictEqual(generated.length, 2);
			const warnings = collector.snapshot("@scope/pkg").flatMap((r) => r.targetGroups.flatMap((g) => g.warnings));
			assert.strictEqual(warnings.length, 2);
			assert.containSubset(warnings[0], { source: "meta", code: "bundle-manifest-workspace-discovery-failed" });
			assert.include(warnings[0]?.text, "missingName");
		}),
	);

	it.effect("warns once per group for each retired tsdoctor.json source, naming the file and the rename", () =>
		Effect.gen(function* () {
			const collector = new BuildCollector();
			const generated: string[] = [];
			yield* run({
				cwd: "/pkg",
				packageName: "@scope/pkg",
				tsconfigPath: "/pkg/tsconfig.json",
				groups: [
					{ id: "npm", name: "@scope/pkg" },
					{ id: "github", name: "@org/pkg" },
				],
				entries: { index: "./src/index.ts" },
				exportsMap: { ".": "./src/index.ts" },
				meta: {},
				collector,
				ci: false,
				loadBundleManifestSources: async () => ({
					leaf: undefined,
					project: undefined,
					retiredSources: ["/pkg/tsdoctor.json", "/repo/tsdoctor.json"],
				}),
				generateMeta: async (opts) => {
					generated.push(opts.outMetaDir);
					return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
				},
			});
			// a warning, not a failure: the meta pass still runs for every group
			assert.strictEqual(generated.length, 2);
			const warnings = collector.snapshot("@scope/pkg").flatMap((r) => r.targetGroups.flatMap((g) => g.warnings));
			assert.strictEqual(warnings.length, 4);
			assert.containSubset(warnings[0], {
				source: "meta",
				code: "bundle-manifest-retired-source",
				file: "/pkg/tsdoctor.json",
				text: "/pkg/tsdoctor.json is no longer read; rename it to bundle.json",
			});
			assert.sameMembers(
				warnings.map((w) => w.file),
				["/pkg/tsdoctor.json", "/pkg/tsdoctor.json", "/repo/tsdoctor.json", "/repo/tsdoctor.json"],
			);
		}),
	);

	it.effect("records an invalid bundle.json source in the collector and fails the pass", () =>
		Effect.gen(function* () {
			const collector = new BuildCollector();
			const generated: string[] = [];
			assert.instanceOf(
				yield* run({
					cwd: "/pkg",
					packageName: "@scope/pkg",
					tsconfigPath: "/pkg/tsconfig.json",
					groups: [{ id: "npm", name: "@scope/pkg" }],
					entries: { index: "./src/index.ts" },
					exportsMap: { ".": "./src/index.ts" },
					meta: {},
					collector,
					ci: false,
					loadBundleManifestSources: async () => {
						throw new BundleManifestSourceError({ path: "/pkg/bundle.json", cause: new Error("bad") });
					},
					generateMeta: async (opts) => {
						generated.push(opts.outMetaDir);
						return { apiJsonPath: "/x", apiJsonFilename: "pkg.api.json" };
					},
				}).pipe(Effect.flip),
				BundleManifestSourceError,
			);
			assert.deepStrictEqual(generated, []);
			const errors = collector.snapshot("@scope/pkg").flatMap((r) => r.targetGroups.flatMap((g) => g.errors));
			assert.strictEqual(errors.length, 1);
			assert.containSubset(errors[0], {
				source: "meta",
				code: "bundle-manifest-source-invalid",
				file: "/pkg/bundle.json",
			});
		}),
	);

	it.effect("records a sidecar emit failure in the collector and fails the pass", () =>
		Effect.gen(function* () {
			const collector = new BuildCollector();
			assert.instanceOf(
				yield* run({
					cwd: "/pkg",
					packageName: "@scope/pkg",
					tsconfigPath: "/pkg/tsconfig.json",
					groups: [{ id: "npm", name: "@scope/pkg" }],
					entries: { index: "./src/index.ts" },
					exportsMap: { ".": "./src/index.ts" },
					meta: {},
					collector,
					ci: false,
					loadBundleManifestSources: async () => ({ leaf: undefined, project: undefined }),
					generateMeta: async () => {
						throw new BundleManifestEmitError({
							packageName: "@scope/pkg",
							path: "/pkg/dist/prod/npm/meta/bundle.json",
							cause: Object.assign(new Error("read-only"), { code: "EACCES" }),
						});
					},
				}).pipe(Effect.flip),
				BundleManifestEmitError,
			);
			const errors = collector.snapshot("@scope/pkg").flatMap((r) => r.targetGroups.flatMap((g) => g.errors));
			assert.strictEqual(errors.length, 1);
			assert.containSubset(errors[0], {
				source: "meta",
				code: "bundle-manifest-emit-failed",
				file: "/pkg/dist/prod/npm/meta/bundle.json",
			});
			assert.include(errors[0]?.text, "read-only");
		}),
	);

	it.effect("records an Open Graph generation failure in the collector and fails the pass", () =>
		Effect.gen(function* () {
			const collector = new BuildCollector();
			assert.instanceOf(
				yield* run({
					cwd: "/pkg",
					packageName: "@scope/pkg",
					tsconfigPath: "/pkg/tsconfig.json",
					groups: [{ id: "npm", name: "@scope/pkg" }],
					entries: { index: "./src/index.ts" },
					exportsMap: { ".": "./src/index.ts" },
					meta: {},
					collector,
					ci: false,
					loadBundleManifestSources: async () => ({ leaf: undefined, project: undefined }),
					generateMeta: async () => {
						throw new OgGenerateError({ packageName: "@scope/pkg", cause: new Error("renderer exploded") });
					},
				}).pipe(Effect.flip),
				OgGenerateError,
			);
			const errors = collector.snapshot("@scope/pkg").flatMap((r) => r.targetGroups.flatMap((g) => g.errors));
			assert.strictEqual(errors.length, 1);
			assert.containSubset(errors[0], { source: "meta", code: "og-generate-failed" });
			assert.include(errors[0]?.text, "renderer exploded");
		}),
	);
});
