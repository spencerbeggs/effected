// Workspace-root discovery, expressed over `@effected/walker`.
//
// The markers, in priority order: a `pnpm-workspace.yaml`, then a
// `package.json` carrying a `workspaces` field. Walker's per-probe error
// absorption is load-bearing — one unreadable ancestor must not hide a valid
// root above it.

import { PackageJsonFormat } from "@effected/package-json";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Walker from "@effected/walker/Walker";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { Attr } from "./internal/telemetry.js";
import type { WorkspaceMarker } from "./WorkspaceMarker.js";
import { WorkspaceRootMatch, probedMarkers } from "./WorkspaceMarker.js";

/** How the not-found message names the `package.json` marker: only one with a `workspaces` field counts. */
const PACKAGE_JSON_MARKER_PROSE = 'package.json with a "workspaces" field';

/**
 * Options for {@link WorkspaceRoot}'s `find`.
 *
 * @remarks
 * Both bounds are passed straight through to `@effected/walker`'s
 * `Walker.ascend`; this package does not re-decide either.
 *
 * @public
 */
export interface FindWorkspaceRootOptions {
	/**
	 * A ceiling directory. The ascent stops after probing it, so an unmarked
	 * `stopAt` fails typed as {@link WorkspaceRootNotFoundError} rather than
	 * silently escaping into an enclosing repository.
	 *
	 * @remarks
	 * Resolved to an absolute path before comparison, exactly as `cwd` is — a
	 * relative or non-normalized ceiling that never string-matched an ancestor
	 * would reintroduce the unbounded ascent it was passed to prevent.
	 */
	readonly stopAt?: string;
	/**
	 * Hard cap on the number of directories probed.
	 *
	 * @remarks
	 * A non-integer or non-positive value is a **defect**, not a typed failure —
	 * it is developer wiring, and walker's guard raises it.
	 *
	 * @defaultValue 256
	 */
	readonly maxDepth?: number;
	/**
	 * The markers that count, matched in their fixed priority order
	 * (`pnpm-workspace.yaml` first) whatever order they are listed in.
	 *
	 * @remarks
	 * Pass `["pnpm-workspace.yaml"]` for a pnpm-only tool: pnpm ignores
	 * `package.json#workspaces`, so a member package that kept the field (common
	 * after a migration to pnpm) must not read as the root. An empty list is a
	 * **defect**, like a bad `maxDepth`.
	 *
	 * @defaultValue every marker, `WORKSPACE_MARKERS`
	 */
	readonly markers?: ReadonlyArray<WorkspaceMarker>;
}

/**
 * Raised when no workspace root can be found by ascending from a directory.
 *
 * @remarks
 * `markers` records what was probed, so the failure names the contract rather
 * than paraphrasing it in prose.
 *
 * @public
 */
export class WorkspaceRootNotFoundError extends Schema.TaggedError<WorkspaceRootNotFoundError>()(
	"WorkspaceRootNotFoundError",
	{
		/** The directory the ascent started from. */
		searchPath: Schema.String,
		/** The marker filenames probed at each ancestor. */
		markers: Schema.Array(Schema.String),
		/**
		 * The resolved ceiling the ascent was bounded by, when one was supplied.
		 *
		 * @remarks
		 * Absent means the ascent ran to the filesystem root. Its presence is what
		 * lets a caller tell "there is no workspace root anywhere above me" from
		 * "there is none below the ceiling I set" — two failures that otherwise
		 * render identically.
		 */
		stopAt: Schema.optionalKey(Schema.String),
	},
) {
	/** Renders the search path, probed markers and any ceiling into a one-line message. */
	override get message(): string {
		const bound = this.stopAt === undefined ? "" : ` up to ${this.stopAt}`;
		// Worded here, not in `markers`: a bare `package.json` would claim the
		// probe looked for a file a single-package repo plainly has, when only one
		// carrying a `workspaces` field counts. `markers` keeps the raw filenames.
		const looked = this.markers.map((marker) => (marker === "package.json" ? PACKAGE_JSON_MARKER_PROSE : marker));
		return `No workspace root above ${this.searchPath}${bound} (looked for ${looked.join(", ")})`;
	}
}

/**
 * Which of `markers` makes `dir` a workspace root, in priority order: a
 * `pnpm-workspace.yaml`, or a `package.json` with a `workspaces` field.
 *
 * A malformed root `package.json` is "not a root", not an error — the ascent
 * continues past it, matching walker's absorption contract.
 */
const markerOf = (
	dir: string,
	markers: ReadonlyArray<WorkspaceMarker>,
): Effect.Effect<Option.Option<WorkspaceMarker>, never, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		if (markers.includes("pnpm-workspace.yaml")) {
			const pnpmWorkspace = yield* fs
				.exists(path.join(dir, "pnpm-workspace.yaml"))
				.pipe(Effect.orElseSucceed(() => false));
			if (pnpmWorkspace) return Option.some<WorkspaceMarker>("pnpm-workspace.yaml");
		}
		if (!markers.includes("package.json")) return Option.none();

		const packageJson = path.join(dir, "package.json");
		const hasManifest = yield* fs.exists(packageJson).pipe(Effect.orElseSucceed(() => false));
		if (!hasManifest) return Option.none();

		const content = yield* fs.readFileString(packageJson).pipe(Effect.orElseSucceed(() => "{}"));
		// Unparseable text and valid JSON that is not an object (`null`, an
		// array, a scalar) both mean "not a root". A bare `JSON.parse` lets
		// `null` through, and reading `.workspaces` off it would throw a
		// TypeError — a defect inside this never-failing effect.
		const parsed = PackageJsonFormat.parseObjectResult(content);
		const isRoot =
			Result.isSuccess(parsed) && parsed.success.workspaces !== undefined && parsed.success.workspaces !== null;
		return isRoot ? Option.some<WorkspaceMarker>("package.json") : Option.none();
	});

/**
 * The ascent both `WorkspaceRoot.find` (through the service) and
 * `WorkspaceRoot.locate` (straight from `R`) run: one implementation, so the
 * two cannot disagree about which root a set of options names. Not spanned —
 * each caller opens its own named span.
 */
const locateIn = (
	cwd: string,
	options: FindWorkspaceRootOptions | undefined,
): Effect.Effect<WorkspaceRootMatch, WorkspaceRootNotFoundError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const path = yield* Path.Path;
		// A bad marker list is wiring: it dies here, before any probe.
		const markers = yield* Effect.sync(() => probedMarkers(options?.markers));
		const start = path.resolve(cwd);
		// Resolved, not passed through raw: walker compares the ceiling to each
		// ancestor by string equality, so an unresolved `stopAt` would never
		// match and would silently degrade to the unbounded ascent this option
		// exists to prevent.
		const ceiling = options?.stopAt === undefined ? undefined : path.resolve(options.stopAt);
		const chain = yield* Walker.ascend(start, {
			// Conditional spreads, not explicit `undefined`: the house rule keeps
			// optional keys absent when unset.
			...(ceiling === undefined ? {} : { stopAt: ceiling }),
			...(options?.maxDepth === undefined ? {} : { maxDepth: options.maxDepth }),
		});
		// `firstMatch` probes sequentially and stops at the first root, so the
		// marker recorded here is the matched directory's own.
		let matched: WorkspaceMarker | undefined;
		const found = yield* Walker.firstMatch(chain, (dir) =>
			Effect.map(markerOf(dir, markers), (marker) => {
				if (Option.isNone(marker)) return false;
				matched = marker.value;
				return true;
			}),
		);
		if (Option.isNone(found) || matched === undefined) {
			return yield* Effect.fail(
				new WorkspaceRootNotFoundError({
					searchPath: start,
					markers,
					...(ceiling === undefined ? {} : { stopAt: ceiling }),
				}),
			);
		}
		yield* Effect.logDebug("Workspace root found").pipe(Effect.annotateLogs(Attr.rootMarker, matched));
		return WorkspaceRootMatch.make({ root: found.value, marker: matched, path: path.join(found.value, matched) });
	});

/**
 * The {@link WorkspaceRoot} service contract.
 *
 * @remarks
 * Named so a consumer can type its own double — or a `Layer.succeed` — against
 * the contract rather than re-deriving it, exactly as `WorkspaceDiscoveryShape`
 * does. Prefer {@link WorkspaceRoot.layerTest} to hand-rolling one.
 *
 * @public
 */
export interface WorkspaceRootShape {
	/**
	 * The nearest workspace root at or above `cwd`.
	 *
	 * @param cwd - The directory to start the ascent from; resolved to an
	 *   absolute path first.
	 * @param options - Optional ascent bounds. Unbounded by default, which
	 *   walks to the filesystem root and can therefore resolve to an enclosing
	 *   repository's root; pass `stopAt` when the caller knows the ceiling.
	 */
	readonly find: (cwd: string, options?: FindWorkspaceRootOptions) => Effect.Effect<string, WorkspaceRootNotFoundError>;
}

/** Whether `descendant` is `ancestor` itself or lies beneath it, on POSIX or win32 separators. */
const isAtOrBelow = (descendant: string, ancestor: string): boolean => {
	if (descendant === ancestor) return true;
	const prefix = ancestor.endsWith("/") || ancestor.endsWith("\\") ? ancestor : `${ancestor}/`;
	return descendant.startsWith(prefix) || descendant.startsWith(prefix.replace(/\/$/, "\\"));
};

/**
 * Locates the workspace root by ascending from a starting directory.
 *
 * @example
 * ```ts
 * import { WorkspaceRoot } from "@effected/workspaces";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const root = yield* WorkspaceRoot;
 *   return yield* root.find("/repo/packages/utils/src");
 * });
 * ```
 *
 * @example
 * Bounded: an unmarked fixture directory fails typed instead of escaping into
 * the enclosing repository.
 *
 * ```ts
 * import { WorkspaceRoot } from "@effected/workspaces";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const roots = yield* WorkspaceRoot;
 *   return yield* roots.find("/tmp/fixture/packages/a", { stopAt: "/tmp/fixture" });
 * });
 * ```
 *
 * @public
 */
export class WorkspaceRoot extends Context.Service<WorkspaceRoot, WorkspaceRootShape>()(
	"@effected/workspaces/WorkspaceRoot",
) {
	/** Builds the service over core `FileSystem` and `Path`. */
	static readonly make: Effect.Effect<WorkspaceRootShape, never, FileSystem.FileSystem | Path.Path> = Effect.gen(
		function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;

			const find = Effect.fn("effected.workspaces.WorkspaceRoot.find")(function* (
				cwd: string,
				options?: FindWorkspaceRootOptions,
			) {
				return (yield* locateIn(cwd, options)).root;
			}, SpanSeal.seal);

			return {
				find: (cwd: string, options?: FindWorkspaceRootOptions) =>
					find(cwd, options).pipe(
						Effect.provideService(FileSystem.FileSystem, fs),
						Effect.provideService(Path.Path, path),
					),
			};
		},
	);

	/**
	 * The nearest workspace root at or above `cwd` and the marker file that made
	 * it one — the Effect form of `locateWorkspaceRootSync`.
	 *
	 * @remarks
	 * The same ascent as the service's `find`, with the same `stopAt`,
	 * `maxDepth` and `markers`, answering a {@link WorkspaceRootMatch} whose
	 * `path` is the matched file. A tool that rewrites the marker (an `export`
	 * writing `pnpm-workspace.yaml`) reads the path from here rather than
	 * re-deriving it from the root.
	 *
	 * It is a static over core `FileSystem` and `Path` in `R`, not a member of
	 * {@link WorkspaceRootShape}: a new member would break every hand-written
	 * `Layer.succeed(WorkspaceRoot, { find })` double. The consequence is that
	 * it never consults a provided `WorkspaceRoot` — a
	 * {@link WorkspaceRoot.layerTest} double does not answer it; a test gives it
	 * a filesystem (an `@effected/memfs` volume) instead. On the same inputs it
	 * agrees with `locateWorkspaceRootSync`, which answers `null` where this
	 * fails {@link WorkspaceRootNotFoundError}.
	 *
	 * @param cwd - The directory to start the ascent from; resolved to an
	 *   absolute path first.
	 * @param options - The ascent bounds and marker filter of `find`.
	 *
	 * @example
	 * ```ts
	 * import { WorkspaceRoot } from "@effected/workspaces";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const match = yield* WorkspaceRoot.locate("/repo/packages/a", { markers: ["pnpm-workspace.yaml"] });
	 *   return match.path; // "/repo/pnpm-workspace.yaml"
	 * });
	 * ```
	 */
	static readonly locate: (
		cwd: string,
		options?: FindWorkspaceRootOptions,
	) => Effect.Effect<WorkspaceRootMatch, WorkspaceRootNotFoundError, FileSystem.FileSystem | Path.Path> = Effect.fn(
		"effected.workspaces.WorkspaceRoot.locate",
	)(function* (cwd: string, options?: FindWorkspaceRootOptions) {
		return yield* locateIn(cwd, options);
	}, SpanSeal.seal);

	/** The live layer. */
	static readonly layer: Layer.Layer<WorkspaceRoot, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
		WorkspaceRoot,
		WorkspaceRoot.make,
	);

	/**
	 * A test double resolving every `find` to `root`, with no filesystem.
	 *
	 * @remarks
	 * Stands in for a hand-written `Layer.succeed` over a `find` that ignores its
	 * arguments. Unlike that, this double **honours `stopAt`**: a `find` that
	 * ignores the ceiling makes a bounded call pass under test and fail against
	 * the live service, which is the failure mode the option exists to catch. A `root` above the ceiling fails
	 * here exactly as it would live, with the same
	 * {@link WorkspaceRootNotFoundError}.
	 *
	 * The ceiling is `path.resolve`d through the injected `Path` service before
	 * the comparison, exactly as the live `make` path does — so a `stopAt`
	 * carrying `..` segments bounds the double identically to the live service,
	 * not by raw string. This is why `makeTest` yields an `Effect` requiring
	 * `Path`: it captures the service once at construction, the same shape as
	 * `make`. Consumers reach for {@link WorkspaceRoot.layerTest}, which provides
	 * `Path.layer` internally, so the requirement never surfaces at their call
	 * site.
	 *
	 * `markers` is honoured the same way: the double's root is marked by
	 * `marker` (`"pnpm-workspace.yaml"` unless given), so a `find` whose
	 * `markers` leave that marker out fails as the live service would, and a
	 * `find` with an empty list dies.
	 *
	 * `maxDepth` is deliberately NOT modelled: the double does not walk, so it has
	 * no depth to cap, and pretending otherwise would encode a fiction. A suite
	 * exercising the depth guard wants the live service over a fixture tree.
	 *
	 * @param root - The root every unbounded `find` resolves to.
	 * @param options - `marker`: the marker the double's root carries.
	 */
	static readonly makeTest = (
		root: string,
		options?: { readonly marker?: WorkspaceMarker | undefined },
	): Effect.Effect<WorkspaceRootShape, never, Path.Path> =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const marker = options?.marker ?? "pnpm-workspace.yaml";
			return {
				find: (cwd: string, findOptions?: FindWorkspaceRootOptions) =>
					Effect.gen(function* () {
						const markers = yield* Effect.sync(() => probedMarkers(findOptions?.markers));
						// Resolve the ceiling through the injected `Path` exactly as the live
						// `make` path does before the raw string comparison in `isAtOrBelow` —
						// an unresolved ceiling (`..` segments) would match differently here
						// than live, the divergence this double exists to prevent.
						const bounded = findOptions?.stopAt !== undefined && !isAtOrBelow(root, path.resolve(findOptions.stopAt));
						if (bounded || !markers.includes(marker)) {
							return yield* Effect.fail(
								new WorkspaceRootNotFoundError({
									// Resolved like the live service's `start`: the layer-bound
									// readers pass `"."` for an omitted cwd.
									searchPath: path.resolve(cwd),
									markers,
									...(findOptions?.stopAt === undefined ? {} : { stopAt: findOptions.stopAt }),
								}),
							);
						}
						return root;
					}),
			};
		});

	/**
	 * The test layer: {@link WorkspaceRoot.makeTest} with `Path.layer` provided.
	 *
	 * @remarks
	 * `makeTest` requires `Path` to normalize the `stopAt` ceiling; this layer
	 * supplies core's `Path.layer` internally, so the requirement never reaches a
	 * consumer — the published type stays `Layer.Layer<WorkspaceRoot>`.
	 *
	 * A parameterized layer factory mints a **fresh reference per call**, and
	 * layers memoize by reference — bind the result to a `const` and reuse it
	 * rather than calling `layerTest(...)` at each composition site.
	 *
	 * Pair it with `WorkspaceDiscovery.layerTest` to stand up the whole discovery
	 * path without a filesystem; between them there is nothing left for a
	 * module-level mock of `@effected/workspaces` to do, and a provided layer
	 * keeps the service graph — and its typed errors — intact.
	 *
	 * @example
	 * ```ts
	 * import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
	 * import { Effect } from "effect";
	 *
	 * const TestRoot = WorkspaceRoot.layerTest("/repo");
	 * const TestDiscovery = WorkspaceDiscovery.layerTest({
	 *   listPackages: () => Effect.succeed([]),
	 * });
	 * // program.pipe(Effect.provide(TestRoot), Effect.provide(TestDiscovery))
	 * ```
	 */
	static readonly layerTest = (
		root: string,
		options?: { readonly marker?: WorkspaceMarker | undefined },
	): Layer.Layer<WorkspaceRoot> =>
		Layer.effect(WorkspaceRoot, WorkspaceRoot.makeTest(root, options)).pipe(Layer.provide(Path.layer));
}
