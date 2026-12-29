// packages/bundler/src/passes/target-groups.ts
// `node:fs` rather than `FileSystem`: the one read is the installed `rolldown-plugin-dts` manifest, found from tsdown's
// own location in the bundler's toolchain, not a file of the package being built. `node:path`'s `join` is a pure string
// operation in the synchronous, exported derivers below.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as SemVer from "@effected/semver/SemVer";
import * as Result from "effect/Result";

/**
 * A build group id: "dev" or any prod byte-variant id (e.g. "npm", "github", a custom key).
 *
 * @public
 */
export type TargetGroupId = string;

/**
 * An output module format the build can emit.
 *
 * @public
 */
export type BuildFormat = "esm" | "cjs";

/**
 * Bundling platform for the JS pass. Defaults to "node". Use "browser" for web runtime partitions.
 *
 * @public
 */
export type BuildPlatform = "node" | "browser" | "neutral";

/**
 * A prod/dev group to build: its folder id and the resolved package name its manifest carries.
 *
 * @public
 */
export interface BuildGroupSpec {
	readonly id: TargetGroupId;
	readonly name: string;
}

/** @public */
export interface DeriveOptions {
	readonly group: TargetGroupId;
	readonly cwd: string;
	readonly version: string;
	readonly entry: Record<string, string>;
	readonly tsconfigPath: string;
	readonly devManifest: "preserve" | "resolve";
	readonly externals?: ReadonlyArray<string>;
	/** JS-pass platform. Defaults to "node"; set "browser" for an RSPress runtime partition. */
	readonly platform?: BuildPlatform | undefined;
	/** Output formats to emit. Defaults to esm-only when unset. */
	readonly format?: ReadonlyArray<BuildFormat> | undefined;
	/** Minify prod output (prod groups only; dev is never minified). Defaults to false. */
	readonly minify?: boolean | undefined;
	/**
	 * Compile-time global replacements forwarded to the build `define`. Merged AFTER the
	 * auto-injected `process.env.__PACKAGE_VERSION__` so a user key of the same name wins.
	 * Values are inserted verbatim (string literals must already be quoted).
	 */
	readonly define?: Record<string, string> | undefined;
	/**
	 * External packages whose declarations should be INLINED into the bundled dts
	 * (the rslib `dtsBundledPackages` equivalent). Maps to tsdown's `deps.onlyBundle`
	 * in the dts pass, so ONLY these node_modules packages are rolled into the
	 * `.d.ts` and every other dependency stays an external `import`. dts-pass-only:
	 * runtime JS bundling is unaffected.
	 */
	readonly bundledPackages?: ReadonlyArray<string> | undefined;
	/**
	 * Force-bundle node_modules (and workspace) JS dependencies into the JS pass.
	 * Consumed here ONLY to decide the JS pass's `unbundle` posture — see
	 * {@link DerivedTsdownOptions.unbundle} — which is the whole of its effect: tsdown
	 * already bundles anything the manifest does not declare as a production dependency,
	 * so no `deps` flag is needed to force it.
	 */
	readonly bundleNodeModules?: boolean | undefined;
}

/**
 * The JS pass: per-module JavaScript, no declarations.
 *
 * The build runs TWO tsdown passes per TargetGroup to the SAME outDir:
 *  - pass 1 (this) emits per-module JS (`unbundle: true`) with `dts: false` and the
 *    default `clean: true`, so it starts from a fresh outDir;
 *  - pass 2 (`DerivedDtsPassOptions`) emits ONLY bundled declarations (`unbundle: false`,
 *    `dts: { dtsOnly: true }` (`emitDtsOnly` below rolldown-plugin-dts 0.30)) with `clean: false`, so it must NOT wipe pass 1.
 *
 * We cannot do this in a single pass: tsdown's `unbundle` maps to rolldown
 * `output.preserveModules` for the WHOLE build, and the dts plugin shares it — so one pass
 * gives EITHER per-module JS + per-module dts OR bundled JS + bundled dts. Per-module dts
 * breaks type portability (TS2883) when a package exports only its root entry, and bundling
 * the JS re-bundles workspace consumers (e.g. silk re-bundling silk-effects crashes at
 * runtime). The split keeps per-module JS (no re-bundle hazard) AND bundled, self-contained
 * declarations (no TS2883).
 *
 * **`unbundle` flips to `false` when `bundleNodeModules` is set.** `bundleNodeModules: true`
 * exists to produce a genuinely self-contained artifact (its own TSDoc already promises this),
 * but `preserveModules` (the per-module JS pass) writes every inlined node_modules dependency
 * out to its OWN sibling file, mirroring its `node_modules/.pnpm/...` (or workspace) path
 * relative to the package root — for BOTH esm and cjs. `npm pack` unconditionally strips any
 * directory literally named `node_modules` from the published tarball, so an esm entry built
 * this way throws `Cannot find module '.../node_modules/.pnpm/.../foo.js'` once packed and
 * installed (the cjs sibling accidentally escapes this: tsdown's own dts pass, which always
 * runs `unbundle: false`, re-emits and overwrites a dual-format build's `.cjs` JS chunk as a
 * side effect of emitting `.d.cts` — see the dts-pass rebuild note in `buildTargetGroups` — so
 * only the esm artifact keeps the broken preserveModules layout). Turning `unbundle` off for
 * the JS pass whenever `bundleNodeModules` is requested makes BOTH formats bundle into one
 * self-contained file, matching what the flag already promises and what the cjs side already
 * does by accident. Scoped to `bundleNodeModules` alone: every other build keeps the default
 * per-module dev-friendly layout unchanged.
 * @public
 */
export interface DerivedTsdownOptions {
	readonly outDir: string;
	readonly sourcemap: boolean;
	readonly minify: boolean;
	readonly format: ReadonlyArray<BuildFormat>;
	/** `false` only when `bundleNodeModules` is set — see the interface TSDoc above. */
	readonly unbundle: boolean;
	/** JS pass starts fresh; it owns the outDir before the dts pass appends to it. */
	readonly clean: true;
	readonly platform: BuildPlatform;
	/**
	 * Controls output file extensions. Always false for this builder.
	 *
	 * tsdown 0.22.2 finding (verified by running a real esm+cjs build of a type:module package):
	 * - With fixedExtension: false, tsdown emits ESM index.js plus CJS index.cjs for a
	 *   type:module package in the JS pass. There is no collision: tsdown derives the .js
	 *   extension for ESM and the .cjs extension for CJS automatically. An earlier M1.1 note
	 *   claimed the two formats collide on ambient .js under fixedExtension: false; that claim
	 *   was wrong and is corrected here.
	 * - This .js plus .cjs scheme is the one we want. It matches the rslib parity target, where
	 *   silk's dual-format output uses import: .js, require: .cjs, and a single types: .d.ts, and
	 *   it matches the flat manifest the emit-manifest transform writes.
	 * - Setting fixedExtension: true would instead yield .mjs plus .cjs (and .d.mts plus .d.cts),
	 *   which is NOT wanted, so dual-format needs no fixedExtension change and we leave it false.
	 * - The matching `.d.ts` / `.d.cts` declarations are emitted by the SEPARATE dts pass (see
	 *   `DerivedDtsPassOptions`), which keeps `unbundle: false` so the declarations are rolled up.
	 */
	readonly fixedExtension: false;
	readonly entry: Record<string, string>;
	/** JS pass emits no declarations; the dts pass owns them. */
	readonly dts: false;
	readonly define: Record<string, string>;
	readonly isProd: boolean;
	/**
	 * CJS named-export interop, the equivalent of rslib's cjsInterop: true. This is the real
	 * tsdown option name, so it threads straight to the build with no rename.
	 *
	 * tsdown 0.22.2 finding (verified against the dist Options dts plus the build source):
	 * - cjsDefault is a top-level boolean, default true. The build maps it to rolldown's
	 *   output.exports: cjsDefault ? "auto" : "named", and also silences the MIXED_EXPORT
	 *   warning. With "auto", a module whose only default-style export is a single default
	 *   becomes module.exports = value, while named exports stay attached, so a require() call
	 *   returns the value directly and named exports survive, the interop rslib gives with
	 *   cjsInterop: true.
	 * - We only set it (to true) when cjs is in the format, so esm-only builds leave the tsdown
	 *   default untouched and stay byte-identical to before.
	 */
	readonly cjsDefault?: boolean | undefined;
}

/**
 * The dts pass: bundled (rolled-up, self-contained) declarations only, no JS.
 *
 * Appended to the SAME outDir as the JS pass, so `clean` MUST be false (otherwise it wipes
 * the per-module JS the JS pass just wrote). `unbundle: false` makes rolldown roll the
 * declarations up per public entry, so a type re-exported through the root entry lands inline
 * in `index.d.ts` (fixing TS2883) instead of as a per-module sibling `.d.ts`.
 * `dts: { dtsOnly: true }` (`emitDtsOnly` below rolldown-plugin-dts 0.30) strips the JS chunks this pass would otherwise produce.
 *
 * Dual format: when `format` includes `cjs`, the dts pass still emits both `index.d.ts` (esm)
 * and `index.d.cts` (cjs) to the shared outDir.
 *
 * @public
 */
export interface DerivedDtsPassOptions {
	readonly outDir: string;
	readonly sourcemap: false;
	readonly format: ReadonlyArray<BuildFormat>;
	readonly unbundle: false;
	readonly clean: false;
	readonly platform: "node";
	readonly fixedExtension: false;
	readonly entry: Record<string, string>;
	readonly dts: DtsPassDtsOptions;
	readonly define: Record<string, string>;
	readonly isProd: boolean;
	/** External packages to inline into the bundled dts (tsdown `deps.onlyBundle`). */
	readonly bundledPackages?: ReadonlyArray<string> | undefined;
}

/**
 * The `dts` block both declaration passes hand to tsdown.
 *
 * The generator is pinned to `"tsgo"` — the TypeScript 7.1 declaration-emit API — and the
 * TypeScript module is named explicitly via `tsgo.moduleUrl`, resolved from THIS package's own
 * `typescript` dependency. rolldown-plugin-dts' auto-detection only inspects whatever
 * `typescript` it can reach from its own location, which in a consumer workspace may be a
 * hoisted copy with no API (TypeScript 7.0's main export is a version stub); naming the module
 * makes the pass resolve the same compiler in every install topology.
 *
 * @public
 */
export interface DtsPassDtsOptions {
	readonly tsconfig: string;
	/** Declarations only; read by rolldown-plugin-dts 0.30 and later. Exactly one of this and `emitDtsOnly` is set. */
	readonly dtsOnly?: true;
	/** The pre-0.30 spelling of `dtsOnly`; 0.30 still reads it but logs a deprecation warning. */
	readonly emitDtsOnly?: true;
	readonly generator: "tsgo";
	readonly tsgo: { readonly moduleUrl: string };
}

/** The `file://` URL of the TypeScript module this package resolves (its own pinned dependency). */
const typescriptModuleUrl = (): string => import.meta.resolve("typescript");

/** The first rolldown-plugin-dts release that reads `dtsOnly`. */
const DTS_ONLY_SINCE = "0.30.0";

/**
 * Choose the declarations-only option key for a rolldown-plugin-dts version.
 *
 * 0.30 and later read `dtsOnly` and warn on `emitDtsOnly`; earlier releases read only
 * `emitDtsOnly` and silently ignore `dtsOnly`, which would turn the declaration pass into a
 * JS-emitting pass. An unknown or unparsable version gets `emitDtsOnly`, which both lines honour.
 *
 * @public
 */
export const dtsOnlyOption = (
	pluginVersion: string | undefined,
): { readonly dtsOnly: true } | { readonly emitDtsOnly: true } => {
	if (pluginVersion !== undefined) {
		const have = SemVer.parseResult(pluginVersion);
		const want = SemVer.parseResult(DTS_ONLY_SINCE);
		if (Result.isSuccess(have) && Result.isSuccess(want) && have.success.gte(want.success)) {
			return { dtsOnly: true };
		}
	}
	return { emitDtsOnly: true };
};

/**
 * The version of the rolldown-plugin-dts copy tsdown will load, or `undefined` when it cannot
 * be determined. It is resolved from tsdown's own location, not this package's, because a
 * workspace override can point tsdown at a different copy than this package depends on.
 */
const resolveDtsPluginVersion = (): string | undefined => {
	try {
		const fromTsdown = createRequire(fileURLToPath(import.meta.resolve("tsdown")));
		const manifest = JSON.parse(readFileSync(fromTsdown.resolve("rolldown-plugin-dts/package.json"), "utf8")) as {
			readonly version?: unknown;
		};
		return typeof manifest.version === "string" ? manifest.version : undefined;
	} catch {
		return undefined;
	}
};

/** Resolved once per process; a build is one process. */
let dtsPluginVersion: { readonly value: string | undefined } | undefined;
const installedDtsPluginVersion = (): string | undefined => {
	dtsPluginVersion ??= { value: resolveDtsPluginVersion() };
	return dtsPluginVersion.value;
};

/**
 * Build the {@link DtsPassDtsOptions} for a resolved tsconfig path.
 *
 * @param tsconfig - The resolved tsconfig path.
 * @param pluginVersion - The rolldown-plugin-dts version to target; defaults to the copy tsdown loads.
 *
 * @public
 */
export const dtsPassDtsOptions = (
	tsconfig: string,
	pluginVersion: string | undefined = installedDtsPluginVersion(),
): DtsPassDtsOptions => ({
	tsconfig,
	...dtsOnlyOption(pluginVersion),
	generator: "tsgo",
	tsgo: { moduleUrl: typescriptModuleUrl() },
});

/**
 * The output dir for a group: `dist/prod/\<group\>/pkg`, or `dist/dev/pkg` for the unused dev group.
 *
 * @public
 */
export const outDirFor = (cwd: string, group: TargetGroupId): string =>
	group === "dev" ? join(cwd, "dist/dev/pkg") : join(cwd, "dist/prod", group, "pkg");

/**
 * Per-module declarations dir for a prod group: a sibling of `pkg/`, NOT published, used only as
 * API Extractor's diagnostics-run input so locations resolve to per-file source. Kept (not stripped)
 * as a cacheable, inspectable build artifact (issue #162).
 *
 * Each `overrides` partition that writes beside the base has a directory of its own inside it, named by `partition`,
 * its 1-based position in the list. The per-module pass trims a module to what its own entries use, so two partitions
 * that share a module, their own or an inlined one, would otherwise overwrite each other's copy of it.
 *
 * @public
 */
export const declarationsDirFor = (cwd: string, group: TargetGroupId, partition = 0): string =>
	partition === 0
		? join(cwd, "dist/prod", group, "declarations")
		: join(cwd, "dist/prod", group, "declarations", `.partition-${partition}`);

/**
 * Derive the JS-pass tsdown options for one TargetGroup (per-module JS, no dts).
 *
 * @public
 */
export function deriveTargetGroupOptions(options: DeriveOptions): DerivedTsdownOptions {
	const isProd = options.group !== "dev";
	const format = options.format ?? ["esm"];
	const hasCjs = format.includes("cjs");
	return {
		outDir: outDirFor(options.cwd, options.group),
		sourcemap: !isProd,
		// Minify is opt-in (default false) and prod-only: dev never minifies, and prod
		// minifies only when the caller asked. Node libraries favor readable output.
		minify: isProd && (options.minify ?? false),
		format,
		// See DerivedTsdownOptions' TSDoc: bundleNodeModules promises a self-contained
		// artifact, which per-module preserveModules output defeats for esm once packed
		// (npm pack strips node_modules dirs the JS pass wrote its inlined deps into).
		// Turning preserveModules off restores a single bundled file for every format.
		unbundle: !(options.bundleNodeModules ?? false),
		clean: true,
		platform: options.platform ?? "node",
		// Always false: tsdown derives ESM .js plus CJS .cjs for a type:module package, the
		// scheme we want. fixedExtension: true would yield .mjs and break the manifest parity.
		fixedExtension: false,
		entry: options.entry,
		dts: false,
		define: {
			"process.env.__PACKAGE_VERSION__": JSON.stringify(options.version),
			...options.define,
		},
		isProd,
		// Only enable CJS interop when cjs is actually built; esm-only keeps tsdown's default.
		...(hasCjs ? { cjsDefault: true } : {}),
	};
}

/** An entry map without its bin entries. */
const withoutBins = (entry: Record<string, string>): Record<string, string> =>
	Object.fromEntries(Object.entries(entry).filter(([name]) => !name.startsWith("bin/")));

/**
 * Derive the dts-pass tsdown options for one TargetGroup (bundled declarations only).
 *
 * @public
 */
export function deriveDtsPassOptions(options: DeriveOptions): DerivedDtsPassOptions {
	const isProd = options.group !== "dev";
	const format = options.format ?? ["esm"];
	// Bin entries are side-effect-only executables with no exports. Generating a `.d.ts` for them
	// produces an empty `export {};` chunk that makes rolldown-plugin-dts:fake-js emit a spurious
	// SOURCEMAP_BROKEN warning. Excluding them from the dts pass eliminates the warning without
	// affecting the JS pass (bin/cli.js still builds — only declarations are skipped).
	const entry = withoutBins(options.entry);
	return {
		outDir: outDirFor(options.cwd, options.group),
		sourcemap: false,
		format,
		unbundle: false,
		clean: false,
		platform: "node",
		fixedExtension: false,
		entry,
		dts: dtsPassDtsOptions(options.tsconfigPath),
		define: {
			"process.env.__PACKAGE_VERSION__": JSON.stringify(options.version),
			...options.define,
		},
		isProd,
		...(options.bundledPackages !== undefined ? { bundledPackages: options.bundledPackages } : {}),
	};
}

/**
 * The per-module declaration pass of a `declarations = "modules"` build: {@link DerivedDtsPassOptions} with the module
 * tree kept, and no package to inline.
 *
 * @internal
 */
export interface DtsPassOptions extends Omit<DerivedDtsPassOptions, "unbundle" | "bundledPackages"> {
	readonly unbundle: true;
}

/**
 * Derive the per-module declaration pass for one TargetGroup, into the same `pkg/` the JS pass wrote.
 *
 * @internal
 */
export function deriveModuleDtsPassOptions(options: DeriveOptions): DtsPassOptions {
	const { bundledPackages: _refused, ...dts } = deriveDtsPassOptions(options);
	return { ...dts, unbundle: true };
}

/**
 * What the per-module declaration pass reads of one entry partition.
 *
 * @internal
 */
export interface ModuleDtsPartition {
	readonly entry: Record<string, string>;
	readonly format?: ReadonlyArray<BuildFormat> | undefined;
	readonly externals?: ReadonlyArray<string> | undefined;
	readonly dtsExternals?: ReadonlyArray<string> | undefined;
	readonly outSubdir?: string | undefined;
}

/**
 * One run of the per-module declaration pass.
 *
 * @internal
 */
export interface ModuleDtsPass {
	readonly entry: Record<string, string>;
	readonly format: ReadonlyArray<BuildFormat>;
	readonly neverBundle: ReadonlyArray<string>;
	readonly outSubdir?: string;
}

/**
 * Plan a group's per-module declaration passes.
 *
 * @remarks
 * An unbundled pass trims each module to what its own entries use, so two partitions that share a module would
 * overwrite each other's copy of it. Every partition writing into `pkg/` therefore joins one pass over the union of
 * their entries, and only an `outSubdir` partition, whose tree is its own, runs alone and last. That run declares the
 * partition's whole source subtree, as its JS pass compiles it, so a module the first pass also wrote there is written
 * again with every export. The union always has a `.d.ts`;
 * a `.d.cts` goes to the entries whose partition asks for `cjs`, in a run of their own when that is not all of them.
 * The pass writes no JavaScript (see `declarationsOnly`). Bin entries declare nothing and are left out, and a run left
 * with no entry is not planned.
 *
 * @internal
 */
export function moduleDtsPasses(partitions: ReadonlyArray<ModuleDtsPartition>): ReadonlyArray<ModuleDtsPass> {
	const plan = (
		members: ReadonlyArray<ModuleDtsPartition>,
		rest: Pick<ModuleDtsPass, "outSubdir">,
	): ReadonlyArray<ModuleDtsPass> => {
		const union = (of: ReadonlyArray<ModuleDtsPartition>): Record<string, string> =>
			withoutBins(Object.assign({}, ...of.map((partition) => partition.entry)));
		const entry = union(members);
		const cjsEntry = union(members.filter((partition) => partition.format?.includes("cjs")));
		const neverBundle = [...new Set(members.flatMap((p) => [...(p.externals ?? []), ...(p.dtsExternals ?? [])]))];
		const count = Object.keys(entry).length;
		const cjsCount = Object.keys(cjsEntry).length;
		if (count === 0) return [];
		if (cjsCount === count) return [{ entry, format: ["esm", "cjs"], neverBundle, ...rest }];
		return [
			{ entry, format: ["esm"], neverBundle, ...rest },
			...(cjsCount > 0 ? [{ entry: cjsEntry, format: ["cjs"] as const, neverBundle, ...rest }] : []),
		];
	};
	return [
		...plan(
			partitions.filter((partition) => partition.outSubdir === undefined),
			{},
		),
		...partitions.flatMap((partition) =>
			partition.outSubdir === undefined ? [] : plan([partition], { outSubdir: partition.outSubdir }),
		),
	];
}

/**
 * What the JS passes of a `declarations = "modules"` build read of one entry partition to decide which can run together.
 *
 * @internal
 */
export interface ModuleJsPartition extends ModuleDtsPartition {
	readonly platform?: BuildPlatform | undefined;
	readonly css?: unknown;
}

/**
 * Join the partitions a per-module build can compile together, so a module they share keeps every export any of them
 * uses.
 *
 * @remarks
 * The JS pass is unbundled, so it trims a module as the declaration pass does, and the per-module declarations would
 * then name an export the published module lacks. Partitions writing into `pkg/` on one platform with one CSS setting
 * run as one pass over the union of their entries and externals, or as one pass per format when their formats differ:
 * a `.cjs` still goes only to the entries that ask for one. Partitions on different platforms stay apart, because one
 * file cannot be compiled for both, and `trackSharedModules` reports a module they trim. An `outSubdir` partition is
 * always its own.
 *
 * @internal
 */
export function moduleJsPartitions<P extends ModuleJsPartition>(partitions: ReadonlyArray<P>): ReadonlyArray<P> {
	const formatsOf = (partition: P): ReadonlyArray<BuildFormat> => partition.format ?? ["esm"];
	const groups = new Map<string, Array<P>>();
	partitions.forEach((partition, index) => {
		const key =
			partition.outSubdir !== undefined
				? `outSubdir ${index}`
				: JSON.stringify([partition.platform ?? "node", partition.css ?? null]);
		groups.set(key, [...(groups.get(key) ?? []), partition]);
	});
	return [...groups.values()].flatMap((members) => {
		const [first] = members;
		if (first === undefined || members.length === 1) return members;
		const join = (of: ReadonlyArray<P>, format: ReadonlyArray<BuildFormat>): P => ({
			...first,
			entry: Object.assign({}, ...of.map((partition) => partition.entry)),
			externals: [...new Set(members.flatMap((partition) => partition.externals ?? []))],
			format,
		});
		const byFormat = (["esm", "cjs"] as const).map((format) => ({
			format,
			of: members.filter((partition) => formatsOf(partition).includes(format)),
		}));
		if (byFormat.every(({ of }) => of.length === members.length)) return [join(members, ["esm", "cjs"])];
		return byFormat.flatMap(({ format, of }) => (of.length === 0 ? [] : [join(of, [format])]));
	});
}

/** @internal */
export interface DerivedDeclarationsPassOptions {
	readonly outDir: string;
	readonly sourcemap: false;
	readonly format: ReadonlyArray<BuildFormat>;
	readonly unbundle: true;
	readonly platform: "node";
	readonly fixedExtension: false;
	readonly entry: Record<string, string>;
	readonly dts: DtsPassDtsOptions;
	readonly define: Record<string, string>;
	readonly bundledPackages?: ReadonlyArray<string> | undefined;
}

/**
 * Derive the per-module declarations pass (API Extractor diagnostics input). Mirrors
 * {@link deriveDtsPassOptions} but `unbundle: true` (preserveModules → 1:1 source positions),
 * esm-only (AE reads the `.d.ts` entry only), into the `declarations/` sibling dir. Bin entries
 * are dropped (no exports).
 * @internal
 */
export function deriveDeclarationsPassOptions(options: DeriveOptions): DerivedDeclarationsPassOptions {
	const entry = withoutBins(options.entry);
	return {
		outDir: declarationsDirFor(options.cwd, options.group),
		sourcemap: false,
		format: ["esm"],
		unbundle: true,
		platform: "node",
		fixedExtension: false,
		entry,
		dts: dtsPassDtsOptions(options.tsconfigPath),
		define: {
			"process.env.__PACKAGE_VERSION__": JSON.stringify(options.version),
			...options.define,
		},
		...(options.bundledPackages !== undefined ? { bundledPackages: options.bundledPackages } : {}),
	};
}
