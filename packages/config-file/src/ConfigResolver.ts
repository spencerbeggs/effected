import * as Walker from "@effected/walker/Walker";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";

/**
 * A composable config file resolver: one lookup strategy.
 *
 * @remarks
 * `resolve` yields `Option.some(path)` when a config file is found and
 * `Option.none()` when it is not. **Its error channel is `never` by contract**:
 * every filesystem failure — permission denied, ENOTDIR, a broken symlink — is
 * absorbed into `Option.none()`, so a failure on one tier never aborts the
 * chain. This is deliberate: discovery is best-effort.
 *
 * `R` carries the resolver's requirements. The built-ins require
 * `FileSystem.FileSystem | Path.Path`, satisfied once by the consumer's
 * platform layer at the edge.
 *
 * @public
 */
export interface ConfigResolver<R = never> {
	/** The resolver's name, reported in `searched` lists, events and `ConfigSource.resolver`. */
	readonly name: string;
	/** Look up the config file's path: `Option.some(path)` when found, `Option.none()` otherwise. */
	readonly resolve: Effect.Effect<Option.Option<string>, never, R>;
	/**
	 * The same lookup, reporting **how** the file was found rather than only
	 * where.
	 *
	 * @remarks
	 * Optional, and optional forever: a hand-rolled resolver that omits it is a
	 * complete `ConfigResolver`, and the pipeline falls back to `resolve`,
	 * reporting a bare `{ path }` match. Every built-in implements it, and
	 * derives `resolve` from it, so the two can never disagree.
	 *
	 * It exists because a resolver's `name` cannot identify *which* candidate
	 * matched once one resolver probes several — `upwardWalk` with a
	 * `filenames` list, or with `subpaths`, is one resolver with many
	 * candidates. A consumer that needs the anchor directory (a CLI computing
	 * its project root from the discovered config) reads
	 * {@link ConfigMatch.dir} instead of string-matching the discovered path's
	 * tail.
	 */
	readonly resolveMatch?: Effect.Effect<Option.Option<ConfigMatch>, never, R>;
	/**
	 * The same lookup, additionally reporting every candidate path actually
	 * checked on disk, in probe order.
	 *
	 * @remarks
	 * Optional, and optional forever: a hand-rolled resolver that omits it is a
	 * complete `ConfigResolver`, and the pipeline falls back to `resolveMatch`
	 * (then `resolve`), contributing nothing to
	 * `ConfigFileNotFoundError.candidates` — the failure-path mirror of
	 * `ConfigSource.match` degrading to a bare path. Every built-in implements
	 * it, and derives the other two from it, so the three can never disagree.
	 *
	 * It exists because a resolver's `name` under-reports a search once one
	 * resolver probes several candidates: after the `filenames`/`subpaths`
	 * forms of `upwardWalk`, one `searched` entry can hide dozens of probed
	 * paths, and "nothing found, here is what I looked for" becomes less
	 * informative than the chain actually is.
	 *
	 * `probed` reports what the lookup CHECKED, not everything it could have:
	 * a short-circuiting walk lists the prefix ending at the match, and an
	 * absorbed filesystem failure lists nothing.
	 */
	readonly resolveProbe?: Effect.Effect<ConfigProbe, never, R>;
}

/**
 * How a resolver found a config file, not merely where.
 *
 * @remarks
 * `path` is always present; the rest describe the candidate that matched and
 * are populated only when the resolver knows them. `dir` is the **anchor**: the
 * directory the candidate was resolved against — the ancestor `upwardWalk`
 * stopped at, the root `gitRoot`/`workspaceRoot` found, `staticDir`'s `dir`.
 * `subpath` and `filename` are the `subpaths`/`filenames` entries that matched,
 * exactly as the caller spelled them.
 *
 * @public
 */
export interface ConfigMatch {
	/** The filesystem path that matched. */
	readonly path: string;
	/** The directory the matching candidate was resolved against, when the resolver has one. */
	readonly dir?: string;
	/** The `subpaths` entry that matched, when the resolver takes `subpaths`. */
	readonly subpath?: string;
	/** The `filenames`/`filename` entry that matched, when the resolver takes one. */
	readonly filename?: string;
}

/**
 * Options for `ConfigResolver.localOverlay`: how the local file's path
 * derives from the path the wrapped resolver found, by an `infix` or by the
 * caller's own `localPath` function, never both.
 *
 * @remarks
 * Exclusive by type, as `upwardWalk`'s `stopAt` and `ceiling` are: with both
 * set, one would silently win.
 *
 * @public
 */
export type LocalOverlayOptions =
	| {
			/** The name inserted before the last extension, or appended without one. Default `"local"`. */
			readonly infix?: string;
			readonly localPath?: never;
	  }
	| {
			/**
			 * The local file's path for the path the wrapped resolver found. A
			 * relative result is taken against the found file's directory.
			 */
			readonly localPath: (projectPath: string) => string;
			readonly infix?: never;
	  };

/**
 * The full report of one resolver lookup: what matched, and what was checked.
 *
 * @remarks
 * `probed` carries the candidate paths the resolver actually asked the
 * filesystem about, in probe order — for `upwardWalk`, the prefix of its
 * directory-major candidate list ending at the match, or the full list when
 * nothing matched. It exists so the failure path can be as informative as the
 * success path: {@link ConfigMatch} says which candidate won and anchored
 * where; `probed` says what lost, and where the search looked.
 *
 * @public
 */
export interface ConfigProbe {
	/** The match, when a candidate existed on disk. */
	readonly match: Option.Option<ConfigMatch>;
	/**
	 * Candidate paths checked on disk, in probe order. Empty when the lookup
	 * produced no candidate to report — no root found, a platform short-circuit,
	 * or a filesystem failure absorbed across the whole probe.
	 */
	readonly probed: ReadonlyArray<string>;
}

/**
 * Build a resolver from a probe-reporting lookup, deriving `resolveMatch` and
 * `resolve` from it.
 *
 * @remarks
 * Every built-in goes through here, so `resolve`, `resolveMatch` and
 * `resolveProbe` are one implementation and cannot drift.
 */
const fromProbe = <R>(name: string, resolveProbe: Effect.Effect<ConfigProbe, never, R>): ConfigResolver<R> => ({
	name,
	resolve: Effect.map(resolveProbe, (probe) => Option.map(probe.match, (match) => match.path)),
	resolveMatch: Effect.map(resolveProbe, (probe) => probe.match),
	resolveProbe,
});

/** Absorb any failure into an empty probe — the resolver contract. */
const absorb = <R>(effect: Effect.Effect<ConfigProbe, unknown, R>): Effect.Effect<ConfigProbe, never, R> =>
	Effect.catch(effect, (): Effect.Effect<ConfigProbe> => Effect.succeed({ match: Option.none(), probed: [] }));

const cwdOf = (given: string | undefined): string => given ?? globalThis.process?.cwd?.() ?? "/";

/**
 * Options for `ConfigResolver.upwardWalk`.
 *
 * @remarks
 * Exactly one of `filename` and `filenames` is given. `filename` is the
 * original one-name form and keeps working unchanged; `filenames` is the
 * per-directory candidate list — every name is probed at each ancestor before
 * the walk ascends, which is the "config-dir" convention (`.app.toml`, then
 * `app.toml`, then `.config/app.toml`, all at one level) that separate
 * `upwardWalk` entries cannot express, because the chain exhausts one resolver
 * to the filesystem root before starting the next.
 *
 * A `filenames` entry may itself carry a relative directory
 * (`".config/app.toml"`), which is how a mixed convention is spelled without a
 * `subpaths` cross product.
 *
 * At most one of `stopAt` (a lexical ceiling), `ceiling` (a physical one) and
 * `stopAtMarker` (the nearest directory holding a marker) is given. Bound the
 * walk by a path git answered — `Git.repoRoot` — with `ceiling`; `stopAt` never
 * matches a symlink-resolved spelling of the start. Bound it at the repository
 * without running git with `stopAtMarker: [".git"]`.
 *
 * With none of the three, and with any of them when it matches nothing, the
 * walk runs to the filesystem root, and a config file planted in a shared
 * parent directory such as `/tmp` is found like any other. `stopAtMarker` with
 * `requireMarker: true` finds nothing instead, and `acceptMarker` covers the
 * marker planted beside that config file.
 *
 * @public
 */
export type UpwardWalkOptions = (
	| {
			/** The single file name probed at each ancestor directory. */
			readonly filename: string;
			readonly filenames?: undefined;
	  }
	| {
			/**
			 * The candidate file names probed at each ancestor directory, in order,
			 * before the walk ascends.
			 */
			readonly filenames: ReadonlyArray<string>;
			readonly filename?: undefined;
	  }
) &
	(
		| {
				/**
				 * An absolute ceiling the walk stops at, inclusive, compared
				 * LEXICALLY (`Walker.ascend`'s `stopAt`).
				 *
				 * @remarks
				 * A ceiling spelled differently from the walk's own path never
				 * matches, and the walk runs on to the filesystem root. That is
				 * every physical path — `Git.repoRoot`'s answer from a symlinked or
				 * macOS-tmpdir start — so bound by such a path with `ceiling`.
				 */
				readonly stopAt?: string;
				readonly ceiling?: undefined;
				readonly stopAtMarker?: undefined;
				readonly acceptMarker?: undefined;
				readonly requireMarker?: undefined;
		  }
		| {
				/**
				 * A ceiling the walk stops at, inclusive, compared PHYSICALLY: the
				 * nearest ancestor whose real path is the ceiling's real path
				 * (`Walker.ascendWithin`).
				 *
				 * @remarks
				 * For a ceiling that may be spelled differently from the walk's own
				 * path, above all `Git.repoRoot`'s symlink-resolved answer. Omit it
				 * to walk to the filesystem root. A relative ceiling is a defect.
				 * Cannot be combined with `stopAt` or `stopAtMarker`.
				 */
				readonly ceiling?: string;
				readonly stopAt?: undefined;
				readonly stopAtMarker?: undefined;
				readonly acceptMarker?: undefined;
				readonly requireMarker?: undefined;
		  }
		| {
				/**
				 * Entry names, such as `[".git"]`: the walk stops at the nearest
				 * directory holding any of them, inclusive (`Walker.ascendToMarker`).
				 *
				 * @remarks
				 * An entry of any kind counts, so a worktree's `.git` file does. An
				 * empty list, or an empty name, is a defect.
				 *
				 * **When no directory holds a marker, the walk runs to the filesystem
				 * root**, as an unmatched `stopAt` or `ceiling` does. Outside a
				 * repository `[".git"]` therefore bounds nothing, and a config file
				 * planted in a shared parent directory is found. Set `requireMarker`
				 * when that must not happen, and `acceptMarker` too when whoever
				 * plants the file could plant a marker beside it.
				 */
				readonly stopAtMarker: ReadonlyArray<string>;
				/**
				 * Find nothing, and probe nothing, unless the walk met a marker
				 * (one `acceptMarker` accepted, when it is given). Default `false`.
				 *
				 * @remarks
				 * That includes the start directory: outside a repository, a config
				 * file beside the user is not found either. Add a resolver such as
				 * `staticDir` to the chain to look there on purpose.
				 */
				readonly requireMarker?: boolean;
				/**
				 * Whether the `marker` found in `dir` may stop the walk
				 * (`Walker.ascendToMarker`'s `accept`). A refused marker counts as
				 * absent and the walk goes on.
				 *
				 * @remarks
				 * Use it for a marker another user may have planted; the
				 * `Walker.ascendToMarker` documentation has an ownership predicate.
				 * Refusing lengthens the walk: with every marker refused it runs to
				 * the filesystem root unless `requireMarker` is set, and a refused
				 * directory's own config files are still probed when a marker above
				 * it is accepted.
				 *
				 * A resolver never fails, so neither may this: decide what a failed
				 * read means with `Effect.orElseSucceed(() => false)`.
				 */
				readonly acceptMarker?: (
					dir: string,
					marker: string,
				) => Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path>;
				readonly stopAt?: undefined;
				readonly ceiling?: undefined;
		  }
	) & {
		/** Where the walk starts. Defaults to the process cwd. */
		readonly cwd?: string;
		/** Directories probed under each ancestor, in order. Defaults to `["."]`. */
		readonly subpaths?: ReadonlyArray<string>;
		/**
		 * The resolver's reported name. Defaults to `"walk"`.
		 *
		 * @remarks
		 * Two `upwardWalk` entries in one chain otherwise report the same
		 * `"walk"`, so `ConfigSource.resolver` cannot tell them apart. Pass a
		 * distinct name per call — or read `ConfigSource.match` instead, which
		 * identifies the matching candidate rather than the resolver.
		 */
		readonly name?: string;
	};

/** The directories `upwardWalk` probes, nearest first, under whichever bound its options carry. */
const upwardDirs = Effect.fnUntraced(function* (options: UpwardWalkOptions) {
	const cwd = cwdOf(options.cwd);
	if (options.stopAtMarker !== undefined) {
		const { acceptMarker, requireMarker } = options;
		// The chain alone cannot say whether it ended at a marker or at the root, so the predicate records it.
		let met = false;
		const dirs = yield* Walker.ascendToMarker(cwd, options.stopAtMarker, {
			accept: (dir, marker) =>
				Effect.map(acceptMarker?.(dir, marker) ?? Effect.succeed(true), (accepted) => {
					met = accepted;
					return accepted;
				}),
		});
		return requireMarker === true && !met ? [] : dirs;
	}
	if (options.ceiling !== undefined) return yield* Walker.ascendWithin(cwd, Option.some(options.ceiling));
	return yield* Walker.ascend(cwd, { ...(options.stopAt !== undefined && { stopAt: options.stopAt }) });
});

/**
 * Ascend from `cwd` looking for the first directory where `isRoot` reports
 * true, then probe `subpaths` under it. Shared by `gitRoot` and
 * `workspaceRoot`, which differ only in how a "root" is detected.
 */
const rootAnchored = (
	name: string,
	isRoot: (dir: string) => Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>,
	options: { readonly filename: string; readonly cwd?: string; readonly subpaths?: ReadonlyArray<string> },
): ConfigResolver<FileSystem.FileSystem | Path.Path> =>
	fromProbe(
		name,
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dirs = yield* Walker.ascend(cwdOf(options.cwd));

			const root = yield* Walker.firstMatch(dirs, isRoot);
			// No root, no candidates: root detection probes for `.git`/workspace
			// markers, not config paths, so there is nothing config-shaped to
			// report as searched.
			if (Option.isNone(root)) return { match: Option.none<ConfigMatch>(), probed: [] };

			const subpaths = options.subpaths ?? ["."];
			const paths = subpaths.map((sub) => path.join(root.value, sub, options.filename));
			const found = yield* Walker.firstMatch(paths, (candidate) => fs.exists(candidate));
			// As in `upwardWalk`: the checked prefix, ending at the match.
			const probed = Option.match(found, {
				onNone: () => paths,
				onSome: (target) => paths.slice(0, paths.indexOf(target) + 1),
			});
			const match = Option.map(found, (target): ConfigMatch => {
				const matchedSubpath =
					options.subpaths === undefined
						? undefined
						: subpaths.find((sub) => path.join(root.value, sub, options.filename) === target);
				return {
					path: target,
					// The anchor is the ROOT, not the subpath directory: a consumer
					// asking "where is my project" wants the git/workspace root back.
					dir: root.value,
					filename: options.filename,
					...(matchedSubpath !== undefined && { subpath: matchedSubpath }),
				};
			});
			return { match, probed };
		}),
	);

/** `.git` may be a directory (a normal repo) or a file (a worktree pointing at the real repo). */
const isGitRoot = (
	dir: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		return yield* fs.exists(path.join(dir, ".git"));
	});

/**
 * Decode a `package.json` text to `Some` exactly when it is a JSON object
 * carrying a `workspaces` key, whatever that key's value (`null` included).
 *
 * @remarks
 * Field presence is all a root check needs, so the struct is
 * `{ workspaces: Unknown }` rather than a `package-json` dependency. It is
 * built once at module scope; `decodeUnknownOption` never throws, which is
 * what keeps a malformed manifest from leaking a defect through a predicate
 * whose error channel is `PlatformError`.
 */
const decodeWorkspacesManifest = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Struct({ workspaces: Schema.Unknown })),
);

/** A workspace root is marked by `pnpm-workspace.yaml`, or a `package.json` with a `workspaces` field. */
const isWorkspaceRoot = (
	dir: string,
): Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		if (yield* fs.exists(path.join(dir, "pnpm-workspace.yaml"))) return true;
		const pkgPath = path.join(dir, "package.json");
		if (yield* fs.exists(pkgPath)) {
			// A typed decode that never throws: invalid JSON, a non-object value
			// (`null`, `42`, `[]`) or a missing key is `None`, never a defect.
			return Option.isSome(decodeWorkspacesManifest(yield* fs.readFileString(pkgPath)));
		}
		return false;
	});

/**
 * Built-in resolvers, in the order a typical chain uses them.
 *
 * @public
 */
export class ConfigResolver {
	private constructor() {}

	/** Resolves to `target` when it exists on disk, or `Option.none()` when it does not — no walking, no filename convention. */
	static readonly explicitPath = (target: string): ConfigResolver<FileSystem.FileSystem | Path.Path> =>
		fromProbe(
			"explicit",
			absorb(
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const exists = yield* fs.exists(target);
					// No `dir`: an explicit path names a file, not an anchored candidate.
					return {
						match: exists ? Option.some<ConfigMatch>({ path: target }) : Option.none<ConfigMatch>(),
						probed: [target],
					};
				}),
			),
		);

	/** Resolves `path.join(dir, filename)` when it exists on disk, or `Option.none()` when it does not. */
	static readonly staticDir = (options: {
		readonly dir: string;
		readonly filename: string;
	}): ConfigResolver<FileSystem.FileSystem | Path.Path> =>
		fromProbe(
			"static",
			absorb(
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const candidate = path.join(options.dir, options.filename);
					const exists = yield* fs.exists(candidate);
					return {
						match: exists
							? Option.some<ConfigMatch>({ path: candidate, dir: options.dir, filename: options.filename })
							: Option.none<ConfigMatch>(),
						probed: [candidate],
					};
				}),
			),
		);

	/**
	 * Resolves the `*.local.*` sibling of the file `resolver` finds: for
	 * `/repo/app.toml`, `/repo/app.local.toml`, when it exists.
	 *
	 * @remarks
	 * The overlay half of the committed-config-plus-local-overrides pattern.
	 * Put it ahead of the resolver it wraps and load with
	 * `MergeStrategy.overlay`, so the local file may hold only the keys it
	 * changes.
	 *
	 * The sibling is found beside whatever `resolver` found, never searched for
	 * on its own. Two separate walks for `app.local.toml` and `app.toml` can
	 * stop in different directories, so a stray local file in a parent
	 * directory would overlay the wrong project's config.
	 *
	 * The local path comes from one of two exclusive options. `infix` names
	 * the overlay (default `"local"`); it goes before the last extension, or
	 * after the name when there is none: `.apprc` becomes `.apprc.local`.
	 * `localPath` replaces that rule with the caller's own, a function from the
	 * path `resolver` found to the local file's path, for a naming the infix
	 * cannot spell (`x.cfg` → `x.cfg.local.toml`) or one an application shares
	 * with its own lints. A relative result is taken against the found file's
	 * directory. A result naming the found file itself finds nothing, since a
	 * file overlaid on itself would be read twice. The function runs inside
	 * the lookup, so a throw from it is a defect, not a quiet miss.
	 *
	 * `resolver` runs again inside this one, which costs one more lookup. The
	 * reported name is `local(<resolver name>)` under either option.
	 *
	 * @example
	 * ```ts
	 * import { ConfigResolver, MergeStrategy } from "@effected/config-file";
	 *
	 * const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
	 * const resolvers = [ConfigResolver.localOverlay(project), project];
	 * const strategy = MergeStrategy.overlay<{ readonly port: number }>();
	 * ```
	 *
	 * @example
	 * The caller's own rule: `/repo/x.cfg` overlaid by `/repo/x.cfg.local.toml`.
	 *
	 * ```ts
	 * import { ConfigResolver } from "@effected/config-file";
	 *
	 * const project = ConfigResolver.explicitPath("/repo/x.cfg");
	 * const local = ConfigResolver.localOverlay(project, { localPath: (found) => `${found}.local.toml` });
	 * ```
	 */
	static readonly localOverlay = <R>(
		resolver: ConfigResolver<R>,
		options?: LocalOverlayOptions,
	): ConfigResolver<R | FileSystem.FileSystem | Path.Path> =>
		fromProbe(
			`local(${resolver.name})`,
			absorb(
				Effect.gen(function* () {
					const base: Option.Option<ConfigMatch> =
						resolver.resolveMatch !== undefined
							? yield* resolver.resolveMatch
							: Option.map(yield* resolver.resolve, (found) => ({ path: found }));
					if (Option.isNone(base)) return { match: Option.none<ConfigMatch>(), probed: [] };
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const found = base.value.path;
					const foundDir = path.dirname(found);
					let candidate: string;
					if (options?.localPath !== undefined) {
						const chosen = options.localPath(found);
						candidate = path.isAbsolute(chosen) ? chosen : path.join(foundDir, chosen);
					} else {
						const infix = options?.infix ?? "local";
						const name = path.basename(found);
						const ext = path.extname(name);
						candidate = path.join(
							foundDir,
							ext === "" ? `${name}.${infix}` : `${name.slice(0, -ext.length)}.${infix}${ext}`,
						);
					}
					// The found file overlaid on itself is not an overlay.
					if (path.normalize(candidate) === path.normalize(found)) {
						return { match: Option.none<ConfigMatch>(), probed: [] };
					}
					const exists = yield* fs.exists(candidate);
					const dir = path.dirname(candidate);
					const filename = path.basename(candidate);
					return {
						match: exists ? Option.some<ConfigMatch>({ path: candidate, dir, filename }) : Option.none<ConfigMatch>(),
						probed: [candidate],
					};
				}),
			),
		);

	/**
	 * Ascends from `cwd` (or the process cwd) toward `stopAt`, `ceiling` or the
	 * nearest `stopAtMarker`, resolving the first `subpaths/filename`
	 * combination found at each level.
	 *
	 * @remarks
	 * `filenames` replaces `filename` with a per-directory candidate list: every
	 * name is probed at one ancestor before the walk ascends, so a child's
	 * second candidate still beats a parent's first. Registering one resolver
	 * per filename cannot do this — the chain runs a resolver to the filesystem
	 * root before starting the next.
	 *
	 * `name` overrides the reported `"walk"` so two walks in one chain are
	 * distinguishable; `ConfigSource.match` identifies the matching candidate
	 * more precisely still.
	 *
	 * @example
	 * A project config looked for no higher than the repository's root. Outside
	 * a repository it finds nothing, rather than a file in a parent directory
	 * others can write to.
	 *
	 * ```ts
	 * import { ConfigResolver } from "@effected/config-file";
	 *
	 * const project = ConfigResolver.upwardWalk({
	 * 	filenames: [".app.toml", "app.toml"],
	 * 	stopAtMarker: [".git"],
	 * 	requireMarker: true,
	 * });
	 * ```
	 */
	static readonly upwardWalk = (options: UpwardWalkOptions): ConfigResolver<FileSystem.FileSystem | Path.Path> =>
		fromProbe(
			options.name ?? "walk",
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const subpaths = options.subpaths ?? ["."];
				const filenames = options.filenames ?? [options.filename];
				const dirs = yield* upwardDirs(options);
				// Directory-major, then subpath, then filename: every candidate at one
				// ancestor is exhausted before the walk ascends. A parent's first
				// candidate must never beat a child's second, which is exactly what
				// registering one resolver per filename would do.
				const candidates: Array<ConfigMatch> = [];
				for (const dir of dirs) {
					for (const sub of subpaths) {
						for (const filename of filenames) {
							candidates.push({
								path: path.join(dir, sub, filename),
								dir,
								filename,
								...(options.subpaths !== undefined && { subpath: sub }),
							});
						}
					}
				}
				const paths = candidates.map((candidate) => candidate.path);
				const found = yield* Walker.firstMatch(paths, (candidate) => fs.exists(candidate));
				// `firstMatch` short-circuits at the first existing candidate, so the
				// paths actually CHECKED are the prefix ending at the match — the full
				// list only when nothing was found.
				const probed = Option.match(found, {
					onNone: () => paths,
					onSome: (target) => paths.slice(0, paths.indexOf(target) + 1),
				});
				// `firstMatch` returns the path; recover the descriptor that produced it.
				const match = Option.flatMap(found, (target) =>
					Option.fromNullishOr(candidates.find((candidate) => candidate.path === target)),
				);
				return { match, probed };
			}),
		);

	/**
	 * Ascends from `cwd` to the nearest workspace root — a directory with a
	 * `pnpm-workspace.yaml`, or a `package.json` carrying a `workspaces` field —
	 * then resolves the first `subpaths/filename` combination found under it.
	 */
	static readonly workspaceRoot = (options: {
		readonly filename: string;
		readonly cwd?: string;
		readonly subpaths?: ReadonlyArray<string>;
	}): ConfigResolver<FileSystem.FileSystem | Path.Path> => rootAnchored("workspace", isWorkspaceRoot, options);

	/**
	 * Ascends from `cwd` to the nearest git root — a directory containing a
	 * `.git` entry, directory or file (the latter for a worktree) — then
	 * resolves the first `subpaths/filename` combination found under it.
	 */
	static readonly gitRoot = (options: {
		readonly filename: string;
		readonly cwd?: string;
		readonly subpaths?: ReadonlyArray<string>;
	}): ConfigResolver<FileSystem.FileSystem | Path.Path> => rootAnchored("git", isGitRoot, options);

	/**
	 * Resolves `<dir>/<app>/<filename>` under the system config root (`/etc` by
	 * default). Always `Option.none()` on Windows, where `/etc` has no meaning.
	 */
	static readonly systemEtc = (options: {
		readonly app: string;
		readonly filename: string;
		/**
		 * System config root. Defaults to `/etc`. Overridable primarily so tests
		 * can point at a writable temp directory — the real `/etc` is not writable
		 * in test environments — and as an escape hatch for non-standard layouts.
		 */
		readonly dir?: string;
	}): ConfigResolver<FileSystem.FileSystem | Path.Path> =>
		fromProbe(
			"system",
			absorb(
				Effect.gen(function* () {
					// `/etc` has no meaning on Windows; short-circuit to "not found".
					if (globalThis.process?.platform === "win32") return { match: Option.none<ConfigMatch>(), probed: [] };
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					const base = options.dir ?? "/etc";
					const dir = path.join(base, options.app);
					const candidate = path.join(dir, options.filename);
					const exists = yield* fs.exists(candidate);
					return {
						match: exists
							? Option.some<ConfigMatch>({ path: candidate, dir, filename: options.filename })
							: Option.none<ConfigMatch>(),
						probed: [candidate],
					};
				}),
			),
		);
}
