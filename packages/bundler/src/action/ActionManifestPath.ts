import * as Confine from "@effected/walker/Confine";
import * as Yaml from "@effected/yaml/Yaml";
import * as YamlFormat from "@effected/yaml/YamlFormat";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import type { ActionConfig } from "../config/ActionConfig.js";
import { ActionYmlPathError, ManifestPathError } from "./ActionErrors.js";
import { within } from "./PersistTarget.js";
import { realOrResolved } from "./tree.js";

/** The `runs` keys that name a bundle. */
const RUNS_KEYS = ["main", "pre", "post"] as const;

/**
 * `runs.main`, `runs.pre` and `runs.post` as the document writes them, the non-empty strings only; none for a document
 * that does not parse.
 *
 * @internal
 */
export const runsPaths = (text: string): ReadonlyArray<readonly [(typeof RUNS_KEYS)[number], string]> => {
	const parsed = Yaml.parseResult(text);
	if (Result.isFailure(parsed)) return [];
	const runs = (parsed.success as { readonly runs?: unknown } | null)?.runs;
	if (runs === null || typeof runs !== "object") return [];
	return RUNS_KEYS.flatMap((key) => {
		const value = (runs as Readonly<Record<string, unknown>>)[key];
		return typeof value === "string" && value.length > 0 ? [[key, value] as const] : [];
	});
};

/**
 * The bytes the persisted `action.yml` holds: the manifest as it is when it sits in the package, and otherwise with
 * each `runs` path that resolves, from the manifest's directory, inside the package rewritten relative to the package,
 * so `action/dist/main.js` in a root manifest becomes `dist/main.js` beside the persisted copy. The rewrite is a
 * comment- and style-preserving YAML edit; a path that leaves the package, or a document the edit refuses, is kept as
 * written, and the persisted `runs` check then names it.
 *
 * @internal
 */
export const persistedManifest = Effect.fnUntraced(function* (manifest: string, cwd: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const bytes = yield* fs.readFile(manifest);
	const manifestDir = yield* realOrResolved(path.dirname(manifest));
	const packageDir = yield* realOrResolved(cwd);
	// A manifest in the package itself is the layout the persisted copy already has.
	if (manifestDir === packageDir) return bytes;
	const text = new TextDecoder().decode(bytes);
	let rewritten = text;
	for (const [key, specified] of runsPaths(text)) {
		const resolved = path.resolve(manifestDir, specified);
		if (resolved === packageDir || !within(path, packageDir, resolved)) continue;
		const persisted = path.relative(packageDir, resolved).split(path.sep).join("/");
		if (persisted === specified) continue;
		const edited = YamlFormat.modifyToStringResult(rewritten, ["runs", key], persisted);
		if (Result.isSuccess(edited)) rewritten = edited.success;
	}
	return rewritten === text ? bytes : new TextEncoder().encode(rewritten);
});

/**
 * Where an action's manifest, its `action.yml`, lives, from the `[action] manifest` key.
 *
 * @public
 */
export class ActionManifestPath {
	private constructor() {}

	/** The manifest's path relative to the package when `[action] manifest` is absent. */
	static readonly DEFAULT = "action.yml";

	/**
	 * The absolute path of the action's manifest.
	 *
	 * @remarks
	 * With `manifest` absent it is `action.yml` in `cwd`, resolved lexically, as it always was. A set `manifest` is
	 * resolved against `cwd` and confined to `root` by `@effected/walker`'s `Confine.real`, links followed, and the
	 * answer is its real path; one that leaves the root, cannot be resolved (a dangling link) or names the root itself
	 * fails {@link ManifestPathError}. The file need not exist: a missing manifest is validation's to report.
	 *
	 * @param config - The action's config.
	 * @param options - The package directory and the workspace root, both absolute.
	 */
	static readonly resolve: (
		config: ActionConfig,
		options: { readonly cwd: string; readonly root: string },
	) => Effect.Effect<string, ManifestPathError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(function* (
		config: ActionConfig,
		options: { readonly cwd: string; readonly root: string },
	) {
		const path = yield* Path.Path;
		if (config.manifest === undefined) return path.resolve(options.cwd, ActionManifestPath.DEFAULT);
		const configured = config.manifest;
		return yield* Confine.real(path.resolve(options.root), path.resolve(options.cwd, configured)).pipe(
			Effect.mapError(
				(cause) => new ManifestPathError({ path: configured, root: options.root, reason: cause.reason, cause }),
			),
		);
	});

	/**
	 * Checks that each `runs.main`, `runs.pre` and `runs.post` of the manifest names a built file, resolving it from the
	 * manifest's own directory.
	 *
	 * @remarks
	 * A path that lands in the package's `dist/` is looked up in `distDir`, where the bundles were written: the
	 * package's own `dist/`, or the staging directory a check or a `dist = false` build uses. Any other path is looked up
	 * where it resolves. A missing manifest, one that does not parse, or one with no `runs` paths passes. The first path
	 * that names no file fails {@link ActionYmlPathError}, with `specifiedPath` as the manifest writes it.
	 *
	 * @param manifest - The manifest's absolute path, from {@link ActionManifestPath.resolve}.
	 * @param options - `cwd` is the package directory and `distDir` is where its bundles are.
	 */
	static readonly checkRuns: (
		manifest: string,
		options: { readonly cwd: string; readonly distDir: string },
	) => Effect.Effect<void, ActionYmlPathError | PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =
		Effect.fnUntraced(function* (manifest: string, options: { readonly cwd: string; readonly distDir: string }) {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			if (!(yield* fs.exists(manifest))) return;
			const manifestDir = yield* realOrResolved(path.dirname(manifest));
			const dist = path.join(yield* realOrResolved(options.cwd), "dist");
			for (const [entryType, specifiedPath] of runsPaths(yield* fs.readFileString(manifest))) {
				const resolved = path.resolve(manifestDir, specifiedPath);
				const expectedPath =
					resolved !== dist && within(path, dist, resolved)
						? path.join(options.distDir, path.relative(dist, resolved))
						: resolved;
				if (!(yield* fs.exists(expectedPath))) {
					return yield* new ActionYmlPathError({ entryType, specifiedPath, expectedPath });
				}
			}
		});
}
