// packages/bundler/src/passes/strip-maps.ts
import * as GlobPattern from "@effected/glob/GlobPattern";
import type { DescendError } from "@effected/walker";
import { descend } from "@effected/walker";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";

/** `.d.ts.map` / `.d.cts.map` at any depth, dot-directories included. */
const STRIPPABLE_MAPS = Result.getOrThrow(
	GlobPattern.compileResult("**/*.d.{ts,cts}.map", GlobPattern.GlobPatternOptions.make({ dot: true })),
);

/** The `sourceMappingURL` comment that ends a declaration file, with the newline it keeps in front of it. */
const TRAILING_MAP_COMMENT = /(^|\n)\/\/# sourceMappingURL=[^\n]*\n?$/;

/**
 * Options for {@link removeDeclarationMaps}.
 *
 * @public
 */
export interface RemoveDeclarationMapsOptions {
	/**
	 * Also drops the `//# sourceMappingURL=` line that ends each declaration file whose map was removed. Off by default,
	 * which leaves every declaration file's bytes alone.
	 */
	readonly dropComments?: boolean | undefined;
}

/**
 * Remove declaration source-map files (`.d.ts.map` / `.d.cts.map`) from a built `pkg`
 * directory, returning the removed paths.
 *
 * The dts pass emits these next to each `.d.ts` (the resolved dts tsconfig sets
 * `declarationMap: true`) because API Extractor reads them during meta generation to
 * resolve original-source positions. But they are dead weight in a PUBLISHED package —
 * they reference `.ts` sources the tarball does not ship — and they leak local source
 * paths, so the prod build strips them AFTER meta generation has consumed them. The dev
 * build keeps them (it is never published, and `savvy build --target meta` reads them).
 *
 * Recurses, but skips `node_modules` so it does not traverse a self-contained bundle's
 * vendored tree — only the package's own emitted declarations carry maps worth stripping.
 * @public
 */
export const removeDeclarationMaps: (
	pkgDir: string,
	options?: RemoveDeclarationMapsOptions,
) => Effect.Effect<
	ReadonlyArray<string>,
	DescendError | PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function* (pkgDir, options) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	// An absent dir walks to no matches, and an unreadable one is skipped, as the old walk's readdir catch did.
	// Symlinked directories are not entered (the old Dirent walk never did).
	const root = path.resolve(pkgDir);
	const maps = yield* descend(STRIPPABLE_MAPS, { cwd: root, prune: ["node_modules"], onUnreadable: "skip" });
	const removed: Array<string> = [];
	for (const rel of maps) {
		// Removed through the resolved path, answered in the caller's spelling of the directory.
		yield* fs.remove(path.join(root, rel), { force: true });
		removed.push(path.join(pkgDir, rel));
		if (options?.dropComments !== true) continue;
		const declaration = path.join(root, rel.slice(0, -".map".length));
		// A map with no declaration file beside it has no comment to drop.
		if (!(yield* fs.exists(declaration))) continue;
		const text = yield* fs.readFileString(declaration);
		const stripped = text.replace(TRAILING_MAP_COMMENT, "$1");
		if (stripped !== text) yield* fs.writeFileString(declaration, stripped);
	}
	return removed;
});
