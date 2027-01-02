// The composite layers.
//
// The composites split on PLATFORM REQUIREMENTS, not on a feature flag:
// `layer` needs a filesystem, `layerWithGit` additionally needs core's
// `ChildProcessSpawner` (behind `@effected/git`'s `Git` service) to run git.

import * as LocalExec from "@effected/commands/LocalExec";
import { Git } from "@effected/git";
import type {
	CatalogAssemblyError,
	CatalogResolver,
	DependencyResolutionError,
	Manifest,
	UnresolvedDependencyError,
	WorkspaceResolver,
} from "@effected/npm";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";
import { ChangeDetector } from "./ChangeDetector.js";
import type { ConfigDependencyHooksSubprocessOptions } from "./ConfigDependencyHooks.js";
import { ConfigDependencyHooks } from "./ConfigDependencyHooks.js";
import { layerFindOptions } from "./internal/layerRoot.js";
import type { LockfileReaderOptions } from "./LockfileReader.js";
import { LockfileReader } from "./LockfileReader.js";
import type { DetectedPackageManager } from "./PackageManagerName.js";
import { PackageManagerDetector } from "./PackageManagerName.js";
import type { WorkspaceCatalogsOptions } from "./WorkspaceCatalogs.js";
import { WorkspaceCatalogs } from "./WorkspaceCatalogs.js";
import type { WorkspaceDiscoveryOptions } from "./WorkspaceDiscovery.js";
import { WorkspaceDiscovery } from "./WorkspaceDiscovery.js";
import type { WorkspaceMarker } from "./WorkspaceMarker.js";
import { WorkspaceRoot } from "./WorkspaceRoot.js";
import type { WorkspaceSnapshotsOptions } from "./WorkspaceSnapshots.js";
import { WorkspaceSnapshots } from "./WorkspaceSnapshots.js";

/**
 * Options shared by the composite layers.
 *
 * @remarks
 * Derived from the option shapes of the services a composite builds —
 * {@link WorkspaceDiscoveryOptions}, {@link LockfileReaderOptions} and
 * {@link WorkspaceCatalogsOptions} — and handed to each of them unchanged, so a
 * root-resolving option one service grows cannot silently stop at the
 * composite. `cwd`, `stopAt` and `markers` are re-declared here only to document them as
 * the one concern they are across the composite.
 *
 * @public
 */
export interface WorkspacesOptions extends WorkspaceDiscoveryOptions, LockfileReaderOptions, WorkspaceCatalogsOptions {
	/**
	 * The directory every root-consuming service resolves the workspace root
	 * from — one explicit concern, applied uniformly.
	 *
	 * @defaultValue `"."`, resolved through the injected core `Path` on
	 * first use — the working directory on a host that exposes `process`.
	 */
	readonly cwd?: string;
	/**
	 * A ceiling for the root ascent from `cwd`, forwarded to EVERY
	 * root-resolving service the composite builds — {@link WorkspaceDiscovery},
	 * {@link LockfileReader}, {@link WorkspaceCatalogs} and, on the git
	 * composites, {@link WorkspaceSnapshots}.
	 *
	 * @remarks
	 * Inclusive and resolved to an absolute path, as {@link WorkspaceRoot}'s
	 * `find` does. Pass `stopAt: cwd` for a checkout nested inside someone
	 * else's workspace: every service then fails with
	 * {@link WorkspaceRootNotFoundError} consistently, instead of discovery
	 * refusing the enclosing workspace while the lockfile and catalog reads
	 * adopt it. A checkout that is itself a workspace root still resolves.
	 *
	 * @defaultValue no ceiling — the ascent runs to the filesystem root.
	 */
	readonly stopAt?: string | undefined;
	/**
	 * The markers that count as a workspace root, forwarded to EVERY
	 * root-resolving service the composite builds, exactly as `stopAt` is.
	 *
	 * @remarks
	 * Pass `["pnpm-workspace.yaml"]` for a pnpm-only tool: a member package that
	 * kept `package.json#workspaces` then reads as a member of the enclosing pnpm
	 * workspace for discovery, the lockfile, the catalogs and `at(ref)` alike,
	 * never as a root of its own for some of them. An empty list is a
	 * **defect** at first use.
	 *
	 * @defaultValue every marker, `WORKSPACE_MARKERS`
	 */
	readonly markers?: ReadonlyArray<WorkspaceMarker> | undefined;
}

/**
 * Options for the composites that additionally provide {@link WorkspaceSnapshots}
 * — {@link Workspaces.layerWithGit} and the two config-dependency variants.
 *
 * @remarks
 * {@link WorkspacesOptions} plus whatever {@link WorkspaceSnapshotsOptions}
 * adds, so `seedCatalogs` reaches `at(ref)` through the composite instead of
 * forcing a consumer to hand-compose the graph just to pass one option. The
 * two interfaces agree on `cwd`, which stays one explicit concern applied
 * uniformly.
 *
 * @public
 */
export interface WorkspacesGitOptions extends WorkspacesOptions, WorkspaceSnapshotsOptions {}

/**
 * Every service the git-free composite layer provides.
 *
 * @public
 */
export type WorkspacesServices =
	WorkspaceRoot | PackageManagerDetector | WorkspaceDiscovery | LockfileReader | WorkspaceCatalogs;

// The subprocess composites' hooks layer: the shared default reference unless
// the caller chose how the fetch rung spawns pnpm.
const subprocessHooks = (options: ConfigDependencyHooksSubprocessOptions | undefined) =>
	options?.pnpm === undefined
		? ConfigDependencyHooks.layerSubprocess
		: ConfigDependencyHooks.layerSubprocessWith({ pnpm: options.pnpm });

// Shared composition helper for Workspaces.layer,
// Workspaces.layerWithConfigDependencies and
// Workspaces.layerWithConfigDependenciesSubprocess; the public contracts live
// on those statics. It takes the ConfigDependencyHooks layer EXPLICITLY —
// built once per composite and handed to WorkspaceCatalogs here and, by
// `layerWithGitAndHooks`, to WorkspaceSnapshots — so both services replay through ONE
// hooks reference (layer memoization is by reference) while the composite's
// OUTPUT never carries ConfigDependencyHooks: `WorkspacesServices` is
// unchanged. Generic in R so a hooks layer carrying an extra requirement (the
// subprocess variant's ChildProcessSpawner) threads it through to the
// composite's R.
const compose = <R = never>(
	options: WorkspacesOptions | undefined,
	hooks: Layer.Layer<ConfigDependencyHooks, never, R>,
): Layer.Layer<WorkspacesServices, never, FileSystem.FileSystem | Path.Path | R> => {
	const roots = WorkspaceRoot.layer;
	const detector = PackageManagerDetector.layer;
	const discovery = WorkspaceDiscovery.layer(options).pipe(Layer.provide(roots));
	const lockfiles = LockfileReader.layer(options).pipe(
		Layer.provide(roots),
		Layer.provide(detector),
		Layer.provide(discovery),
	);
	const catalogs = WorkspaceCatalogs.layerWithHooks(hooks, options).pipe(
		Layer.provide(roots),
		Layer.provide(lockfiles),
	);

	// PublishabilityDetector is deliberately ABSENT from this merge. Supplying a
	// default here made the npm-semantics choice invisible and, because
	// `Layer.mergeAll` is last-wins, made the natural spelling of an override —
	// `Layer.mergeAll(myDetector, Workspaces.layer())` — silently lose to it.
	// For the service that decides whether a package publishes and where, a
	// silent revert to "publishes to the public registry" is the worst failure
	// available. Note the composite does not REQUIRE a detector either — nothing
	// inside it consumes one, so `R` stays `FileSystem | Path`. The requirement
	// surfaces in the R of each operation that asks a publishability question
	// (`VersioningStrategy.detect`, e.g.), which is where unwired programs fail
	// to compile; a consumer that never asks never supplies a policy.
	return Layer.mergeAll(roots, detector, discovery, lockfiles, catalogs);
};

/**
 * The composite layers.
 *
 * @public
 */
export class Workspaces {
	private constructor() {}

	/**
	 * Every service that needs only a filesystem: root, package-manager
	 * detection, discovery, lockfile reading and catalogs.
	 *
	 * @remarks
	 * Requires core `FileSystem` and `Path`, which the consumer provides at the
	 * edge (`@effect/platform-node`, `@effect/platform-bun`, or a test's
	 * `@effected/memfs` volume).
	 *
	 * **`PublishabilityDetector` is neither provided nor required here.** The
	 * composite supplies no default policy, and — because nothing inside it asks
	 * a publishability question — it does not require one in `R` either. The
	 * requirement surfaces in the `R` of each operation that
	 * asks (`VersioningStrategy.detect`, e.g.), so a program that asks and never
	 * wires a detector fails to compile at that operation, and a program that
	 * never asks never supplies a publish policy. Wire one explicitly where
	 * needed: `Layer.mergeAll(Workspaces.layer(), PublishabilityDetector.layerNpm)`.
	 *
	 * **Bind the result to a `const`.** This is a parameterized factory and
	 * layers memoize by reference, so calling it twice builds everything twice.
	 *
	 * @example
	 * ```ts
	 * import { Workspaces } from "@effected/workspaces";
	 * import { Layer } from "effect";
	 *
	 * const WorkspacesLayer = Workspaces.layer();
	 * const AppLayer = Layer.provide(WorkspacesLayer, PlatformLayer);
	 * ```
	 */
	static layer(options?: WorkspacesOptions): Layer.Layer<WorkspacesServices, never, FileSystem.FileSystem | Path.Path> {
		return compose(options, ConfigDependencyHooks.layerNoop);
	}

	/**
	 * The git-free composite, but with catalog assembly that **replays config
	 * dependency `pnpmfile.cjs` hooks** —
	 * {@link WorkspaceCatalogs.layerWithConfigDependencies} in place of the
	 * default no-op catalogs layer.
	 *
	 * @remarks
	 * Identical requirement set to {@link Workspaces.layer}; the only
	 * difference is that config-dependency code is executed in process. Opt in
	 * deliberately — the default {@link Workspaces.layer} never executes
	 * config-dependency code.
	 *
	 * **Bind the result to a `const`.**
	 */
	static layerWithConfigDependencies(
		options?: WorkspacesOptions,
	): Layer.Layer<WorkspacesServices, never, FileSystem.FileSystem | Path.Path> {
		return compose(options, ConfigDependencyHooks.layerLive);
	}

	/**
	 * The git-free composite with config-dependency hook replay in a `node`
	 * **child process** —
	 * {@link WorkspaceCatalogs.layerWithConfigDependenciesSubprocess} in place of
	 * the in-process replay.
	 *
	 * @remarks
	 * Same typed semantics as {@link Workspaces.layerWithConfigDependencies}; the
	 * difference is mechanism, and it matters in exactly one environment class: a
	 * **bundled** consumer. The in-process replay's computed dynamic `import()`
	 * is compiled by bundlers (rspack among them) into a context module that
	 * throws `Cannot find module 'file:///…'` at runtime, which makes
	 * `WorkspaceCatalogs.releaseAgeGate()` unreachable from any bundled GitHub
	 * Action. Here the computed import runs inside a `node` child process whose
	 * program text is a static string handed over argv, so nothing computed
	 * enters the bundle graph.
	 *
	 * The extra requirement is core's `ChildProcessSpawner`, provided once at
	 * the edge (`@effect/platform-node`'s `NodeServices.layer`) — the same
	 * sanctioned R-widening as {@link Workspaces.layerWithGit}, and the reason
	 * this is a separate composite rather than a flag: a consumer that keeps the
	 * in-process replay should not have to be able to spawn a subprocess.
	 *
	 * `pnpm` chooses how the fetch rung spawns pnpm, as for
	 * {@link ConfigDependencyHooks.layerSubprocessWith}.
	 *
	 * **Bind the result to a `const`.**
	 */
	static layerWithConfigDependenciesSubprocess(
		options?: WorkspacesOptions & ConfigDependencyHooksSubprocessOptions,
	): Layer.Layer<
		WorkspacesServices,
		never,
		FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
	> {
		return compose(options, subprocessHooks(options));
	}

	/**
	 * The git-free composite plus {@link ChangeDetector} and
	 * {@link WorkspaceSnapshots}, over `@effected/git`'s `Git` service.
	 *
	 * @remarks
	 * The extra requirement is core's `ChildProcessSpawner` (behind `Git`),
	 * which is why it is a separate layer rather than a flag: a consumer that
	 * never detects changes or reads at a ref should not have to be able to
	 * spawn a subprocess. The consumer provides `ChildProcessSpawner` once at
	 * the edge (`@effect/platform-node`'s `NodeServices.layer`); a test
	 * provides `Git.layerTest({ … })` — git's own shipped double, whose
	 * unstubbed members die named — and needs no repository on disk.
	 */
	static layerWithGit(
		options?: WorkspacesGitOptions,
	): Layer.Layer<
		WorkspacesServices | ChangeDetector | WorkspaceSnapshots | Git,
		never,
		FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
	> {
		return Workspaces.layerWithGitAndHooks(ConfigDependencyHooks.layerNoop, options);
	}

	/**
	 * {@link Workspaces.layerWithGit} over
	 * {@link Workspaces.layerWithConfigDependencies} — snapshots, change
	 * detection and git, with catalog assembly that **replays config dependency
	 * `pnpmfile.cjs` hooks**.
	 *
	 * @remarks
	 * `layerWithGit` wires the no-op catalogs layer, so this is the composite to
	 * reach for when you want snapshots, git and hook replay together without
	 * assembling the service graph by hand.
	 *
	 * Requirements are unchanged from {@link Workspaces.layerWithGit}: a
	 * filesystem, a path service, and core's `ChildProcessSpawner` (behind
	 * `Git`). The in-process replay adds no requirement of its own — it is a
	 * dynamic `import()`, not a subprocess. **If the consumer is bundled, reach
	 * for {@link Workspaces.layerWithGitAndConfigDependenciesSubprocess}
	 * instead**; the computed import does not survive a bundler, and the
	 * `ChildProcessSpawner` the subprocess variant needs is already required
	 * here for git, so on this composite the subprocess form costs nothing extra.
	 *
	 * Opt in deliberately: this executes config-dependency code in process, and
	 * {@link Workspaces.layerWithGit} never does.
	 *
	 * **Bind the result to a `const`.** A parameterized factory mints a fresh
	 * reference per call and layers memoize by reference.
	 *
	 * @example
	 * ```ts
	 * import { Workspaces } from "@effected/workspaces";
	 *
	 * const KitLayer = Workspaces.layerWithGitAndConfigDependencies();
	 * ```
	 */
	static layerWithGitAndConfigDependencies(
		options?: WorkspacesGitOptions,
	): Layer.Layer<
		WorkspacesServices | ChangeDetector | WorkspaceSnapshots | Git,
		never,
		FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
	> {
		return Workspaces.layerWithGitAndHooks(ConfigDependencyHooks.layerLive, options);
	}

	/**
	 * {@link Workspaces.layerWithGitAndConfigDependencies}, with the hook replay
	 * in a `node` **child process** rather than in process.
	 *
	 * @remarks
	 * Same typed semantics; the difference is mechanism, and it decides whether
	 * catalog assembly works at all in a **bundled** consumer — see
	 * {@link Workspaces.layerWithConfigDependenciesSubprocess} for why the
	 * in-process computed `import()` dies under a bundler.
	 *
	 * **This composite's requirement set is identical to the in-process one.**
	 * The subprocess replay needs core's `ChildProcessSpawner`, which this
	 * composite already requires for `Git` — so unlike the git-free pair, there
	 * is no R-widening to weigh here and a bundled consumer pays nothing to be
	 * correct. Prefer this variant whenever the program ships as a bundle.
	 *
	 * `pnpm` chooses how the fetch rung spawns pnpm, as for
	 * {@link ConfigDependencyHooks.layerSubprocessWith}.
	 *
	 * **Bind the result to a `const`.**
	 *
	 * @example
	 * ```ts
	 * import { Workspaces } from "@effected/workspaces";
	 *
	 * // A bundled CLI or MCP server: the computed import never enters the graph.
	 * const KitLayer = Workspaces.layerWithGitAndConfigDependenciesSubprocess();
	 * ```
	 */
	static layerWithGitAndConfigDependenciesSubprocess(
		options?: WorkspacesGitOptions & ConfigDependencyHooksSubprocessOptions,
	): Layer.Layer<
		WorkspacesServices | ChangeDetector | WorkspaceSnapshots | Git,
		never,
		FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
	> {
		return Workspaces.layerWithGitAndHooks(subprocessHooks(options), options);
	}

	/**
	 * The git composite over a **caller-supplied** hooks layer — the same graph
	 * as {@link Workspaces.layerWithGit} and its two config-dependency
	 * variants, with the `ConfigDependencyHooks` policy chosen by the caller.
	 *
	 * @remarks
	 * The three fixed git composites are this function applied to
	 * {@link ConfigDependencyHooks.layerNoop}, {@link ConfigDependencyHooks.layerLive}
	 * and {@link ConfigDependencyHooks.layerSubprocess}. It exists for the fourth
	 * policy: {@link ConfigDependencyHooks.layerFrom}, the hermetic seam, which a
	 * snapshot-backed test otherwise cannot reach without rebuilding the whole
	 * git graph by hand. The ONE hooks reference is handed to both `WorkspaceCatalogs`
	 * and `WorkspaceSnapshots`, so `at(ref)` and `worktree()` cannot drift on
	 * which policy they replay. A hooks layer carrying its own requirement (the
	 * subprocess variant's `ChildProcessSpawner`) threads it through to the
	 * composite's `R` unchanged.
	 *
	 * **Bind the result to a `const`.**
	 *
	 * @param hooks - The `ConfigDependencyHooks` layer to wire on both sides.
	 * @param options - The composite options, as for {@link Workspaces.layerWithGit}.
	 *
	 * @example
	 * ```ts
	 * import { ConfigDependencyHooks, Workspaces } from "@effected/workspaces";
	 *
	 * // A test pinning what at(ref) replays for two declared plugin versions.
	 * const KitLayer = Workspaces.layerWithGitAndHooks(
	 *   ConfigDependencyHooks.layerFrom({
	 *     "@scope/plugin@1.0.0": "/fixtures/plugin-1/pnpmfile.mjs",
	 *     "@scope/plugin@2.0.0": "/fixtures/plugin-2/pnpmfile.mjs",
	 *   }),
	 * );
	 * ```
	 */
	static layerWithGitAndHooks<R = never>(
		hooks: Layer.Layer<ConfigDependencyHooks, never, R>,
		options?: WorkspacesGitOptions,
	): Layer.Layer<
		WorkspacesServices | ChangeDetector | WorkspaceSnapshots | Git,
		never,
		FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner | R
	> {
		const core = compose(options, hooks);
		const git = Git.layer;
		return Layer.mergeAll(
			core,
			git,
			ChangeDetector.layer.pipe(Layer.provide(git), Layer.provide(core)),
			WorkspaceSnapshots.layer(options).pipe(Layer.provide(git), Layer.provide(hooks), Layer.provide(core)),
		);
	}

	/**
	 * This package's implementation of `@effected/commands`' `LocalExec`
	 * contract: how to run a project-local binary here.
	 *
	 * @remarks
	 * **An inverted contract, like `@effected/npm`'s `CatalogResolver`.** Tool
	 * discovery needs package-manager detection and workspace-root resolution,
	 * both of which live here, but `@effected/commands` must not depend on this
	 * package. So `commands` declares the narrow `LocalExec` contract and this
	 * package ships the layer.
	 *
	 * **The argv knowledge is not duplicated.** `LocalExec.prefixes(name)` is
	 * the one home of the three managers' `exec`/`dlx`/script-runner prefixes;
	 * this layer
	 * detects *which* manager owns the directory and asks `commands` what that
	 * manager's argv looks like. Neither package reimplements the other's
	 * half.
	 *
	 * **`None` is success.** Outside any workspace — and inside one whose
	 * manager cannot be identified — the answer is `Option.none()`: "there is
	 * no project-local way to run tools here" is an ordinary fact, not an
	 * exceptional one, and a consumer running in a bare directory should not
	 * have to catch an error to learn it. The contract's typed
	 * `LocalExecError` is reserved for **mechanism** failure — a manifest that
	 * exists but cannot be read or parsed, which means something is broken
	 * rather than absent. That is npm's resolver convention, adopted
	 * verbatim. A root run by a manager this package does not launch (an
	 * `UnsupportedPackageManagerError`) fails the same way: the manager is
	 * known, and answering `None` would let a caller run a global tool in its
	 * place.
	 *
	 * `directory` is the resolved **workspace root**, not the caller's cwd: a
	 * project-local launcher has to run where the workspace is. `stopAt` caps
	 * that ascent exactly as {@link WorkspacesOptions.stopAt} does, and a
	 * ceiling with no root at or below it is the same `Option.none()` as no
	 * root at all. `markers` filters the ascent exactly as
	 * {@link WorkspacesOptions.markers} does, so a pnpm-only tool's launcher
	 * runs from the pnpm workspace root, not from a member that kept
	 * `package.json#workspaces`.
	 *
	 * An omitted `cwd` is `"."`, which `WorkspaceRoot.find` resolves through
	 * the injected core `Path` on every call — this layer reads no `process`
	 * itself. Core's `Path.resolve` takes the working directory from
	 * `process.cwd()`, so the default needs a host that exposes `process`. On
	 * a host without one, an omitted `cwd` is a defect (core `Path.resolve`
	 * throws), not a typed failure, so pass `cwd` explicitly there.
	 *
	 * A consumer with no monorepo never needs this layer, and therefore never
	 * installs this package — `LocalExec.layerNoop` and `LocalExec.layerFromLauncher`
	 * are one-liners in `@effected/commands`.
	 *
	 * **Bind the result to a `const`** — a parameterized layer factory mints a
	 * fresh reference per call and layers memoize by reference.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { ToolDiscovery } from "@effected/commands";
	 * import { Workspaces } from "@effected/workspaces";
	 * import { Layer } from "effect";
	 *
	 * // Bound to consts per the warning above: each factory call mints a
	 * // fresh layer reference, and layers memoize by reference.
	 * const LocalExecLayer = Workspaces.localExecLayer();
	 * const WorkspacesLayer = Workspaces.layer();
	 *
	 * const AppLayer = ToolDiscovery.layer.pipe(
	 *   Layer.provide(LocalExecLayer),
	 *   Layer.provide(WorkspacesLayer),
	 *   Layer.provide(NodeServices.layer),
	 * );
	 * ```
	 */
	static localExecLayer(options?: {
		readonly cwd?: string;
		readonly stopAt?: string | undefined;
		readonly markers?: ReadonlyArray<WorkspaceMarker> | undefined;
	}): Layer.Layer<LocalExec.LocalExec, never, PackageManagerDetector | WorkspaceRoot> {
		return Layer.effect(
			LocalExec.LocalExec,
			Effect.gen(function* () {
				const roots = yield* WorkspaceRoot;
				const detector = yield* PackageManagerDetector;

				const context = Effect.gen(function* () {
					// An omitted cwd is `"."`, resolved by `find` through the injected
					// core `Path` per call — never at layer construction — so a
					// `process.chdir` between provide and first use is honoured, and
					// this layer reads no `process` itself.
					const cwd = options?.cwd ?? ".";

					// A ceiling (or a marker filter) that finds no root is the ordinary
					// None case, like any other absent root: nothing project-local to
					// run here.
					const root = yield* roots
						.find(cwd, layerFindOptions(options))
						.pipe(Effect.asSome, Effect.orElseSucceed(Option.none<string>));
					if (Option.isNone(root)) return Option.none<LocalExec.ExecContext>();

					const detected = yield* detector.detect(root.value).pipe(
						Effect.asSome,
						// A detection REFUSAL is not a mechanism failure: the detector
						// found no evidence and declined to guess, which is exactly "no
						// identifiable project-local launcher" — the None case. A
						// WorkspaceManifestError is different in kind and must escape.
						Effect.catchTag("PackageManagerDetectionError", () =>
							Effect.succeed(Option.none<DetectedPackageManager>()),
						),
						// Everything left — a broken manifest, or a root run by a
						// manager the kit does not launch — fails typed. Wrap it in the contract's
						// error, preserving the original structurally rather than
						// flattening it to a message.
						Effect.mapError((cause) => new LocalExec.LocalExecError({ directory: root.value, cause })),
					);
					if (Option.isNone(detected)) return Option.none<LocalExec.ExecContext>();

					return Option.some(LocalExec.makeExecContext(detected.value.name, { directory: root.value }));
				});

				return { context };
			}),
		);
	}

	/**
	 * Resolve every `catalog:` and `workspace:` specifier in one `Manifest`
	 * against the real workspace, in one call — the 90% path. Decode stays at
	 * the consumer's edge: build the `Manifest` with `Manifest.decode` (from
	 * `@effected/npm`), hand it here, and get a new `Manifest` back with
	 * concrete ranges; `toRecord()` returns to the wire shape.
	 *
	 * @remarks
	 * Composes `manifest.resolve()` with a fresh {@link Workspaces.resolverLayer}
	 * per call, so the workspace root is re-discovered from `options.cwd` (or
	 * `"."`, the current working directory resolved through `Path`) on every
	 * invocation. Consumers processing
	 * many manifests should check `manifest.needsResolution` first and skip
	 * the call entirely when no dependency field carries a
	 * `catalog:`/`workspace:` specifier — that predicate is pure and avoids
	 * catalog assembly altogether.
	 *
	 * A specifier the workspace cannot answer fails typed as
	 * `UnresolvedDependencyError`; assembly and mechanism failures surface as
	 * `CatalogAssemblyError` / `DependencyResolutionError`.
	 *
	 * @example
	 * ```ts
	 * import { Manifest } from "@effected/npm";
	 * import { Workspaces } from "@effected/workspaces";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const manifest = yield* Manifest.decode({ dependencies: { effect: "catalog:" } });
	 *   const resolved = manifest.needsResolution ? yield* Workspaces.resolveManifest(manifest) : manifest;
	 *   return resolved.toRecord();
	 * });
	 * ```
	 */
	static readonly resolveManifest: (
		manifest: Manifest,
		options?: WorkspacesOptions,
	) => Effect.Effect<
		Manifest,
		CatalogAssemblyError | DependencyResolutionError | UnresolvedDependencyError,
		FileSystem.FileSystem | Path.Path
	> = Effect.fn("effected.workspaces.Workspaces.resolveManifest")(function* (
		manifest: Manifest,
		options?: WorkspacesOptions,
	) {
		return yield* manifest.resolve().pipe(Effect.provide(Workspaces.resolverLayer(options)));
	}, SpanSeal.seal);

	/**
	 * The one-call resolver factory: {@link Workspaces.resolvers} pre-wired
	 * over {@link Workspaces.layerWithConfigDependencies}, so the two
	 * `@effected/npm` contracts (`CatalogResolver`, `WorkspaceResolver`) need
	 * only a platform (`FileSystem` + `Path`) from the consumer.
	 *
	 * @remarks
	 * This is deliberately a **parameterized layer function, and the fresh
	 * layer per call is the feature**: layers memoize by reference, so each
	 * call mints an unmemoized layer whose root discovery re-runs — including
	 * a per-call resolution of `"."` through `Path` when `options.cwd` is
	 * omitted. A build
	 * tool that changes directory between manifests gets a correct
	 * re-discovery each time precisely because nothing is shared across
	 * calls. When you *want* sharing, bind one call's result to a `const` and
	 * provide that; the memoization rule is unchanged, this factory just
	 * refuses to hide it.
	 *
	 * Catalog assembly replays config-dependency `pnpmfile` hooks (the
	 * `layerWithConfigDependencies` path) — the semantics a real pnpm install
	 * has. Compose {@link Workspaces.resolvers} with {@link Workspaces.layer}
	 * yourself if config-dependency code must not run in process.
	 *
	 * @example
	 * ```ts
	 * import { Workspaces } from "@effected/workspaces";
	 * import { Effect } from "effect";
	 *
	 * const program = doSomethingWithResolvers.pipe(
	 *   Effect.provide(Workspaces.resolverLayer()),
	 * );
	 * ```
	 */
	static resolverLayer(
		options?: WorkspacesOptions,
	): Layer.Layer<CatalogResolver | WorkspaceResolver, never, FileSystem.FileSystem | Path.Path> {
		return Workspaces.resolvers.pipe(Layer.provide(Workspaces.layerWithConfigDependencies(options)));
	}

	/**
	 * The two `@effected/npm` resolver contracts, implemented for real.
	 *
	 * @remarks
	 * Provide this alongside `@effected/package-json`'s `Package.resolve` and
	 * a manifest's `catalog:` and `workspace:` specifiers resolve against the
	 * actual workspace instead of the no-op layers' `Option.none()`.
	 *
	 * @example
	 * ```ts
	 * import { Package } from "@effected/package-json";
	 * import { Workspaces } from "@effected/workspaces";
	 * import { Layer } from "effect";
	 *
	 * const WorkspacesLayer = Workspaces.layer();
	 * const Resolvers = Workspaces.resolvers.pipe(Layer.provide(WorkspacesLayer));
	 * ```
	 */
	static readonly resolvers: Layer.Layer<
		CatalogResolver | WorkspaceResolver,
		never,
		WorkspaceCatalogs | WorkspaceDiscovery
	> = Layer.mergeAll(WorkspaceCatalogs.catalogResolver, WorkspaceDiscovery.workspaceResolver);
}
