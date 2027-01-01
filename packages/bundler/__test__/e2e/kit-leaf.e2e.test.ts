// @module-tag e2e
/**
 * The source-sibling spike: can the kit build with its `@effected/*` siblings resolved to source, with no sibling
 * `dist` anywhere?
 *
 * Run it with `EFFECTED_SPIKE=1 pnpm exec vitest run --project @effected/bundler --coverage.enabled=false kit-leaf`.
 * It builds `packages/cli-kit` in a scratch pnpm workspace that holds cli-kit and its `@effected/*` closure: each
 * package's manifest without `publishConfig.directory`/`linkDirectory`, and a COPY of its `src/`. A symlinked `src/`
 * would answer the wrong question, because tsgo and rolldown realpath it and would then resolve its siblings through
 * the main checkout's `node_modules` into `dist/dev`.
 *
 * Recorded 2026-11-06, Apple Silicon, three alternating runs each, one fresh `node` process per run:
 *
 * | Siblings resolve to | dts pass | js pass | Whole build | Peak RSS |
 * | --- | --- | --- | --- | --- |
 * | source | 462-468 ms | 112-113 ms | 751-757 ms | 294-296 MB |
 * | `dist/dev`, today | 453-458 ms | 171-177 ms | 793-801 ms | 298-303 MB |
 *
 * The dts pass takes 1.03x as long from source against the fallback's 2x limit, so the spike holds. The `dist/dev`
 * row is this bundler, because the old one reports no per-pass time; its own `build:prod` emits the same
 * `index.d.ts` and `package.json` byte for byte, and takes 5.5 s and 1286 MB with its API Extractor pass.
 *
 * Holding on cli-kit alone is weak evidence: its public types are explicit, so its declarations stay byte-identical
 * with every sibling link REMOVED. The probe below is what makes this test able to fail. A wider one-off sweep built
 * 48 of the kit's 49 packages from source with zero `.d.ts` byte differences from the old bundler; the 49th,
 * pnpm-plugin-effected, needs its virtual-module plugin, which that sweep did not pass.
 *
 * `bundledPackages` naming a sibling inlines from the sibling's built declarations, and fails naming the sibling when
 * it has none (tsgo declares only the package's own project, so its source would not do); no kit package uses it. No
 * build here changes directory, so this also proves the emitted manifest's workspace specifiers resolve from
 * `options.cwd`.
 *
 * API Extractor over source siblings holds for cli-kit under CI's rules: with `ci: true` and its own suppressions the
 * build succeeds with no errors and writes `cli-kit.api.json`. That is the only package proven under `ci: true`. A
 * one-off sweep with meta on built the same 48 packages under `ci: false` and no suppressions, so `ae-forgotten-export`
 * could not be fatal there; a `ci: true` sweep belongs to Phase 6. It found every generated `.d.ts`, `.api.json`, meta
 * `package.json`, `tsconfig.json` and `tsdoctor.json` byte-identical to the old bundler's (`kit` and `mcp-kit` also list
 * a stale `engine.api.json` and `mcp.api.json` left in the old dist, which neither bundler wrote). 23 of those packages
 * reported `ae-wrong-input-file-type` naming a sibling's source; that is now accounted as suppressed, which this pins.
 */
import { execFileSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	renameSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";
import { collectExportNames } from "../../src/dts/reexport-stub.js";

const REPO = resolve(import.meta.dirname, "../../../..");
const SPIKE_ENABLED = process.env.EFFECTED_SPIKE === "1";
const SPIKE_TIMEOUT = 300_000;

/** Which of a sibling's exported names a declaration file declares at its top level, whether or not it imports them. */
const inlinedSiblingTypes = (dts: string, siblingNames: ReadonlyArray<string>): ReadonlyArray<string> =>
	siblingNames.filter((name) =>
		new RegExp(
			`^(?:export )?(?:declare )?(?:abstract )?(?:class|const|let|var|enum|function|interface|namespace|type) ${name}\\b`,
			"m",
		).test(dts),
	);

/** The names one source module exports, which must be statically enumerable for the check to mean anything. */
const exportedNames = (file: string): ReadonlyArray<string> => {
	const names = collectExportNames(readFileSync(file, "utf-8"));
	assert.isTrue(names.complete, `${file} has a star re-export`);
	assert.isAbove(names.names.size, 0);
	return [...names.names];
};

/** The names every module of a package of namespaces exports: its index names only the modules. */
const moduleExportedNames = (packageDir: string): ReadonlyArray<string> =>
	exportedNames(join(packageDir, "src", "index.ts")).flatMap((name) =>
		exportedNames(join(packageDir, "src", `${name}.ts`)),
	);

const bareSiblingImports = (dts: string): ReadonlyArray<string> =>
	[...dts.matchAll(/^import .* from "(@effected\/[^"]+)";$/gm)].flatMap((match) => (match[1] ? [match[1]] : []));

describe("the spike's inlining detector", () => {
	it("names a sibling type carried inline, with no import line to give it away", () => {
		assert.deepStrictEqual(inlinedSiblingTypes("declare class Distribution {}\n", ["Distribution", "Other"]), [
			"Distribution",
		]);
		assert.deepStrictEqual(inlinedSiblingTypes("interface Distribution {}\n", ["Distribution"]), ["Distribution"]);
		assert.deepStrictEqual(inlinedSiblingTypes("type Distribution = string;\n", ["Distribution"]), ["Distribution"]);
	});
	it("passes a declaration that only imports it or mentions it in a member", () => {
		const dts =
			'import { Distribution } from "@effected/kit";\ndeclare class Other {\n  type Distribution: string;\n}\n';
		assert.deepStrictEqual(inlinedSiblingTypes(dts, ["Distribution"]), []);
		assert.deepStrictEqual(bareSiblingImports(dts), ["@effected/kit"]);
	});
});

interface Manifest {
	name: string;
	exports?: Record<string, string>;
	scripts?: unknown;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	/** Absent from a package that never publishes, such as the test kit. */
	publishConfig?: { directory?: string; linkDirectory?: boolean };
}

const readManifest = (dir: string): Manifest =>
	JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as Manifest;

/** cli-kit plus every sibling reachable through it: all of its own edges, and the runtime edges of the rest. */
const closureOf = (start: string): ReadonlyArray<string> => {
	const dirByName = new Map<string, string>();
	for (const dir of readdirSync(join(REPO, "packages"))) {
		if (existsSync(join(REPO, "packages", dir, "package.json"))) {
			dirByName.set(readManifest(join(REPO, "packages", dir)).name, dir);
		}
	}
	const seen = new Set<string>();
	const queue = [start];
	while (queue.length > 0) {
		const dir = queue.pop() as string;
		if (seen.has(dir)) continue;
		seen.add(dir);
		const manifest = readManifest(join(REPO, "packages", dir));
		const edges = {
			...manifest.dependencies,
			...manifest.peerDependencies,
			...(dir === start ? manifest.devDependencies : {}),
		};
		for (const name of Object.keys(edges)) {
			const sibling = dirByName.get(name);
			if (sibling !== undefined) queue.push(sibling);
		}
	}
	return [...seen];
};

/** Lays out the scratch workspace and installs it from the store. */
const makeWorkspace = (root: string): void => {
	const closure = closureOf("cli-kit");
	const names = new Set(closure.map((dir) => readManifest(join(REPO, "packages", dir)).name));
	for (const dir of closure) {
		const from = join(REPO, "packages", dir);
		const to = join(root, "packages", dir);
		const manifest = readManifest(from);
		delete manifest.publishConfig?.directory;
		delete manifest.publishConfig?.linkDirectory;
		delete manifest.scripts;
		for (const name of Object.keys(manifest.devDependencies ?? {})) {
			if (name.startsWith("@effected/") && !names.has(name)) delete manifest.devDependencies?.[name];
		}
		mkdirSync(to, { recursive: true });
		writeFileSync(join(to, "package.json"), JSON.stringify(manifest, null, "\t"));
		cpSync(join(from, "src"), join(to, "src"), { recursive: true });
		cpSync(join(from, "tsconfig.json"), join(to, "tsconfig.json"));
	}
	const rootManifest = JSON.parse(readFileSync(join(REPO, "package.json"), "utf-8")) as { devEngines: unknown };
	writeFileSync(
		join(root, "package.json"),
		JSON.stringify({
			name: "spike",
			version: "0.0.0",
			private: true,
			type: "module",
			devEngines: rootManifest.devEngines,
		}),
	);
	writeFileSync(
		join(root, "pnpm-workspace.yaml"),
		readFileSync(join(REPO, "pnpm-workspace.yaml"), "utf-8").replace(
			/packages:\n(?: {2}- .*\n)+/,
			"packages:\n  - packages/*\n",
		),
	);
	cpSync(join(REPO, "pnpm-lock.yaml"), join(root, "pnpm-lock.yaml"));
	execFileSync("pnpm", ["install", "--offline", "--ignore-scripts", "--no-frozen-lockfile"], {
		cwd: root,
		stdio: "pipe",
	});
	// Every package's tsconfig extends the carrier's shared base, which the real root gets from its devDependency.
	mkdirSync(join(root, "node_modules", "@effected"), { recursive: true });
	symlinkSync(join(REPO, "packages", "plugin"), join(root, "node_modules", "@effected", "plugin"));
};

// Never changes directory: the workspace specifiers in the emitted manifest resolve from `cwd`, so this also proves a
// real build does not depend on the process's own directory.
const buildCliKit = (cwd: string, extra: Record<string, unknown> = {}, ci = false) => {
	const config = Schema.decodeUnknownSync(PackageBuildConfig)({
		meta: false,
		dtsExternals: ["@effected/cli-kit", "@effected/cli-kit/ui"],
		...extra,
	});
	return Effect.suspend(() => {
		rmSync(join(cwd, "dist"), { recursive: true, force: true });
		return Bundler.build({ cwd, config, bundle: undefined, noExe: true, plugins: [], ci }).pipe(
			Effect.provide(NodeServices.layer),
		);
	});
};

describe.skipIf(!SPIKE_ENABLED)("cli-kit from source siblings", () => {
	it.effect(
		"builds with bare sibling imports, nothing inlined, and inferred sibling types that need the source",
		() =>
			Effect.gen(function* () {
				// Canonical, because tsgo keys its project by realpath and a symlinked `cwd`, such as macOS's temp directory, misses.
				const root = realpathSync(process.env.EFFECTED_SPIKE_DIR ?? mkdtempSync(join(tmpdir(), "bundler-spike-")));
				yield* Effect.sync(() => makeWorkspace(root));
				const cwd = join(root, "packages", "cli-kit");
				const links = join(cwd, "node_modules", "@effected");
				const pkgDir = join(cwd, "dist", "prod", "npm", "pkg");

				// The setup itself: a sibling link lands on a package root inside the workspace, and no sibling has a dist.
				assert.strictEqual(realpathSync(join(links, "env")), realpathSync(join(root, "packages", "env")));
				assert.isFalse(existsSync(join(root, "packages", "env", "dist")));

				// The real package.
				const result = yield* buildCliKit(cwd);
				const dts = readFileSync(join(pkgDir, "index.d.ts"), "utf-8");
				const imports = bareSiblingImports(dts);
				assert.include(imports, "@effected/env/Audience");
				assert.include(imports, "@effected/kit");
				// A namespaced module's short names can be cli-kit's own (`Style`), so a name cli-kit exports proves nothing.
				const own = exportedNames(join(cwd, "src", "index.ts"));
				const siblingNames = [
					...moduleExportedNames(join(root, "packages", "env")),
					...exportedNames(join(root, "packages", "kit", "src", "index.ts")),
				].filter((name) => !own.includes(name));
				assert.deepStrictEqual(inlinedSiblingTypes(dts, siblingNames), []);
				assert.notStrictEqual(process.cwd(), cwd);
				const emitted = readManifest(pkgDir);
				assert.notInclude(JSON.stringify(emitted), "workspace:");
				assert.notInclude(JSON.stringify(emitted), "catalog:");
				assert.notMatch(dts, /from "\.\.?\/[^"]*(?:packages|src)\//);
				const issues = JSON.parse(readFileSync(result.issuesPath, "utf-8")) as { buildOk: boolean; errors: unknown[] };
				assert.strictEqual(issues.buildOk, true);
				assert.deepStrictEqual(issues.errors, []);
				const passes = result.report.targetGroups[0]?.passes ?? [];
				writeFileSync(
					join(root, "measurements.json"),
					JSON.stringify({
						dtsMs: passes.find((pass) => pass.id === "dts")?.ms,
						jsMs: passes.find((pass) => pass.id === "js")?.ms,
						workerPeakRssKb: process.resourceUsage().maxRSS,
					}),
				);

				// API Extractor over source siblings: the whole build as CI runs it, with cli-kit's own suppressions.
				const withModel = yield* buildCliKit(
					cwd,
					{
						meta: {
							tsdoc: {
								suppressWarnings: [
									{ messageId: "ae-forgotten-export", pattern: "_base" },
									{ messageId: "ae-forgotten-export", pattern: "entry point ui(?:-testing)?\\.d\\.ts$" },
								],
							},
						},
					},
					true,
				);
				const modelDir = join(cwd, "dist", "prod", "npm", "meta");
				assert.isTrue(existsSync(join(modelDir, "cli-kit.api.json")));
				const modelIssues = JSON.parse(readFileSync(withModel.issuesPath, "utf-8")) as {
					buildOk: boolean;
					errors: ReadonlyArray<{ code?: string; text: string }>;
					warnings: ReadonlyArray<{ code?: string; file?: string; text: string }>;
					suppressed: ReadonlyArray<{ code?: string; file?: string; text: string }>;
				};
				assert.strictEqual(modelIssues.buildOk, true);
				assert.deepStrictEqual(modelIssues.errors, []);
				// The diagnostics run reads a sibling's `.ts` and says so: expected of a source link, so accounted as suppressed.
				assert.deepStrictEqual(
					modelIssues.warnings.filter((w) => w.code?.startsWith("ae-")),
					[],
				);
				const foreign = modelIssues.suppressed.filter((w) => w.code === "ae-wrong-input-file-type");
				assert.isNotEmpty(foreign);
				const packagesDir = realpathSync(join(root, "packages"));
				for (const entry of foreign) {
					const fromPackages = relative(packagesDir, entry.file ?? "");
					assert.isFalse(fromPackages.startsWith(".."), entry.file);
					assert.isFalse(fromPackages.startsWith(`cli-kit${sep}`), entry.file);
				}
				const model = JSON.parse(readFileSync(join(modelDir, "cli-kit.api.json"), "utf-8")) as { name: string };
				assert.strictEqual(model.name, "@effected/cli-kit");

				// Inlining a sibling with no build is refused before any pass: tsgo cannot declare its source.
				const refused = yield* Effect.flip(buildCliKit(cwd, { bundledPackages: ["@effected/env"] }));
				assert.strictEqual(refused._tag, "BuildConfigError");
				assert.include(refused.message, "Build @effected/env first");

				// Once it is built, the same config inlines it through the source link. That is also the control for the
				// nothing-inlined check above: real inlining must trip it.
				const envDir = join(root, "packages", "env");
				yield* Bundler.build({
					cwd: envDir,
					config: Schema.decodeUnknownSync(PackageBuildConfig)({ meta: false }),
					bundle: undefined,
					noExe: true,
					plugins: [],
					ci: false,
				}).pipe(Effect.provide(NodeServices.layer));
				// An entry without a glob matches only itself, so it names the subpath the declaration imports.
				yield* buildCliKit(cwd, { bundledPackages: ["@effected/env/Audience"] });
				assert.isNotEmpty(inlinedSiblingTypes(readFileSync(join(pkgDir, "index.d.ts"), "utf-8"), siblingNames));
				rmSync(join(envDir, "dist"), { recursive: true, force: true });

				// The probe: every export's type is inferred across a sibling boundary, so the declaration needs the sibling.
				const manifest = readManifest(cwd);
				manifest.exports = { ...manifest.exports, "./probe": "./src/probe.ts" };
				writeFileSync(join(cwd, "package.json"), JSON.stringify(manifest, null, "\t"));
				const addHidden = (src: string, file: string, name: string) => {
					writeFileSync(join(src, `${file}.ts`), `export interface ${name} { readonly hidden: string }\n`);
					writeFileSync(
						join(src, "index.ts"),
						`${readFileSync(join(src, "index.ts"), "utf-8")}
import type { ${name} } from "./${file}.js";
export const make${name} = (): ${name} => ({ hidden: "x" });
`,
					);
				};
				addHidden(join(root, "packages", "env", "src"), "internal/spikeHidden", "HiddenInNamespaced");
				addHidden(join(root, "packages", "kit", "src"), "spikeHidden", "HiddenInFlat");
				writeFileSync(
					join(cwd, "src", "probe.ts"),
					`import { Audience, makeHiddenInNamespaced } from "@effected/env";
import { makeHiddenInFlat } from "@effected/kit";
export const probeLayer = () => Audience.layerTest("ci");
export const probeNamespaced = () => makeHiddenInNamespaced();
export const probeFlat = () => makeHiddenInFlat();
`,
				);

				yield* buildCliKit(cwd);
				const fromSource = readFileSync(join(pkgDir, "probe.d.ts"), "utf-8");
				assert.match(fromSource, /probeLayer: \(\) => .*\bAudience\.Audience\b/);
				assert.deepStrictEqual(inlinedSiblingTypes(fromSource, siblingNames), []);
				// The known edge, pinned: a sibling's public function returning a type its entry point does not export. From
				// a sibling with a flat index it degrades to `any`, silently. From one that exports `./*` tsgo names the file,
				// though the sibling's `"./internal/*": null` blocks that path for a consumer. The kit has no such site today;
				// see okf/modules/bundler.md.
				assert.match(fromSource, /probeFlat: \(\) => any;|probeFlat: any;/);
				assert.include(fromSource, '=> import("@effected/env/internal/spikeHidden").HiddenInNamespaced;');

				// The control: with the links gone the same source declares `any`, so the assertions above can fail.
				const parked = join(root, "parked-links");
				renameSync(links, parked);
				yield* buildCliKit(cwd);
				assert.match(readFileSync(join(pkgDir, "probe.d.ts"), "utf-8"), /probeLayer: (?:\(\) => )?any;/);
				renameSync(parked, links);
			}),
		SPIKE_TIMEOUT,
	);
});
