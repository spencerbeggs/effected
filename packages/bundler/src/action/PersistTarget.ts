import * as AtomicFile from "@effected/files/AtomicFile";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type { ActionConfig } from "../config/ActionConfig.js";
import { PersistPathError } from "./ActionErrors.js";

/**
 * Where an action's build is persisted, with every path absolute.
 *
 * @public
 */
export class ResolvedPersist extends Schema.Class<ResolvedPersist>("ResolvedPersist")({
	/** Whether the build is persisted at all. */
	enabled: Schema.Boolean,
	/** What the persist path was relative to. */
	base: Schema.Literals(["package", "workspace"]),
	/** The persisted action directory. */
	outputPath: Schema.String,
	/** Whether the package's own `dist/` is kept. */
	keepDist: Schema.Boolean,
	/** The scratch directory a build stages into. */
	stagingDir: Schema.String,
	/** Whether the act boilerplate is generated. */
	actTemplate: Schema.Boolean,
	/** The directory the act boilerplate is rooted at: the package under `"package"`, the workspace under `"workspace"`. */
	actRoot: Schema.String,
	/** The real workspace root, which every file a persist writes must stay inside. */
	root: Schema.String,
}) {}

const STAGING = ".action-staging";

/**
 * Whether `child` is `parent` or lies below it, by the platform's own rules: `resolveWithin` refuses a relative path
 * that climbs out with `..` and its separator, and an absolute one such as another drive's.
 *
 * @internal
 */
export const within = (path: Path.Path, parent: string, child: string): boolean =>
	Option.isSome(path.resolveWithin(parent, path.relative(parent, child)));

/**
 * Where a persist to `target` really writes, whether or not it exists yet: every link on the way followed, a dangling
 * one by its text. `None` when that cannot be found out (a link cycle, a directory that cannot be read), so nothing
 * says the writes would stay in `root`.
 */
const landingOf = (target: string, root: string) =>
	AtomicFile.checkReadable(target, { confineTo: root, links: "resolve" }).pipe(
		Effect.map((answer): Option.Option<string> => {
			if (answer._tag === "Confined") return Option.some(answer.path);
			if (answer._tag === "Absent") return Option.some(answer.wouldResolve);
			// The root itself is refused too, and it is the package's ancestor rather than outside: the caller judges.
			return Option.fromUndefinedOr(answer.resolved ?? answer.wouldResolve);
		}),
		Effect.catchTag("PlatformError", () => Effect.succeedNone),
	);

/**
 * Resolves `[action.persistLocal]` against a package and its workspace root.
 *
 * @public
 */
export class PersistTarget {
	/** The staging directory's name, under the package. */
	static readonly STAGING = STAGING;

	/**
	 * Resolves the persist target, realpathing `cwd` and `root` as `ActionBundle.build` does, and the output path with
	 * every link on the way followed, so the returned `outputPath` is the real directory a persist writes to.
	 *
	 * @remarks
	 * Fails with `PersistPathError` when the path leaves the workspace or cannot be resolved to show that it does
	 * not, when a workspace-based path lands inside the package, when a package-based path lands in its `dist` or its
	 * staging directory, when it is, or contains, the package (which includes the workspace root), when it is or lies inside another package (any directory below the
	 * root holding a `package.json`), or when `dist = false` leaves nothing persisted.
	 *
	 * @param config - The action's config.
	 * @param options - The package directory and the workspace root.
	 */
	static readonly resolve = (
		config: ActionConfig,
		options: { readonly cwd: string; readonly root: string },
	): Effect.Effect<ResolvedPersist, PersistPathError, FileSystem.FileSystem | Path.Path> =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { enabled, base, dist } = config.persistLocal;

			if (!dist && !enabled) {
				return yield* new PersistPathError({ path: config.persistLocal.path ?? "", reason: "dist-without-persist" });
			}

			const real = (requested: string) => {
				const resolved = path.resolve(requested);
				return fs.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));
			};
			const cwd = yield* real(options.cwd);
			const root = yield* real(options.root);

			const fallback = base === "package" ? ".github/actions/local" : `.github/actions/${path.basename(cwd)}`;
			const configured = config.persistLocal.path ?? fallback;
			const lexical = path.resolve(base === "package" ? cwd : root, configured);
			// Every check runs on the real path: a link on the way would carry the writes wherever it points.
			const landing = yield* landingOf(lexical, root);
			if (Option.isNone(landing) || !within(path, root, landing.value)) {
				return yield* new PersistPathError({
					path: Option.getOrElse(landing, () => lexical),
					reason: "outside-workspace",
				});
			}
			const outputPath = landing.value;
			if (base === "workspace" && within(path, cwd, outputPath)) {
				return yield* new PersistPathError({ path: outputPath, reason: "inside-package" });
			}
			if (base === "package") {
				// The build's own dist is cleaned and the staging directory removed, so a persist there is lost or recursive.
				for (const owned of ["dist", STAGING]) {
					if (within(path, path.join(cwd, owned), outputPath)) {
						return yield* new PersistPathError({ path: outputPath, reason: "inside-package" });
					}
				}
			}
			if (within(path, outputPath, cwd)) {
				return yield* new PersistPathError({ path: outputPath, reason: "contains-package" });
			}
			// Any directory strictly below the root, up to the output path itself, that holds a `package.json` is a
			// package a persist would overwrite. The package being built is an ancestor only under base = "package",
			// where its own dist and staging are already refused, so it is skipped.
			for (let dir = outputPath; dir !== root && dir !== path.dirname(dir); dir = path.dirname(dir)) {
				if (dir === cwd) break;
				const found = yield* fs.exists(path.join(dir, "package.json")).pipe(Effect.orElseSucceed(() => false));
				if (found) {
					return yield* new PersistPathError({ path: outputPath, reason: "inside-other-package", packageDir: dir });
				}
			}

			return ResolvedPersist.make({
				enabled,
				base,
				outputPath,
				keepDist: dist,
				stagingDir: path.join(cwd, STAGING),
				actTemplate: config.persistLocal.actTemplate ?? base === "package",
				actRoot: base === "package" ? cwd : root,
				root,
			});
		});
}
