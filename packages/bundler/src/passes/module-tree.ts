import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type { Plugin } from "rolldown";
import { packageNameOf } from "../dts/bundled-siblings.js";
import { packageOwnerOf } from "../internal/package-owner.js";

/** A declaration file. */
const DECLARATION_FILE = /\.d\.[cm]?ts$/;

/**
 * Keeps the per-module declaration pass to declarations.
 *
 * @remarks
 * Under a `cjs` format tsdown builds the JavaScript beside the `.d.cts`. The JS pass has already written those files
 * from every entry, bins and path-only files included, while this pass knows only the entries that declare something
 * and would write them again trimmed to those. So every chunk that is not a declaration file is dropped, first of all
 * the pass's plugins, and none of them sees it.
 *
 * @param onModule - Told the id of each module whose declarations the pass writes.
 */
export const declarationsOnly = (onModule: (id: string) => void): Plugin => ({
	name: "effected:declarations-only",
	generateBundle(_output, bundle) {
		for (const [fileName, chunk] of Object.entries(bundle)) {
			if (chunk.type !== "chunk") continue;
			if (DECLARATION_FILE.test(fileName)) chunk.moduleIds.forEach(onModule);
			else delete bundle[fileName];
		}
	},
});

/**
 * What a module outside the package's own source tree came from: the package's name, or the file's path relative to
 * `cwd` when no other package owns it. Absent for the package's own module.
 *
 * @remarks
 * A workspace link resolves to the sibling's real directory, so a path holding no `node_modules` can still be another
 * package's.
 *
 * @param cwd - The package's directory, canonical.
 */
export const foreignOriginOf = (
	cwd: string,
	id: string,
): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const path = yield* Path.Path;
		const file = id.split("?")[0] ?? id;
		if (!path.isAbsolute(file)) return Option.none();
		const fromCwd = path.relative(cwd, file);
		const segments = fromCwd.split(path.sep);
		// The innermost one, so a pnpm store path names the package and not the store.
		const installed = segments.lastIndexOf("node_modules");
		if (installed !== -1) return Option.some(packageNameOf(segments.slice(installed + 1).join("/")));
		const owner = yield* packageOwnerOf(path.dirname(file));
		// The package itself, or the workspace root above it, which is no package to declare.
		const ownerIsOther = Option.isSome(owner) && path.relative(owner.value[0], cwd).split(path.sep)[0] === "..";
		if (ownerIsOther) return Option.some(String(owner.value[1].name));
		return segments[0] === ".." ? Option.some(segments.join("/")) : Option.none();
	});

/** A module two passes wrote to one file, where the later copy lost an export of the earlier. */
export interface TrimmedModule {
	/** The module, relative to the package. */
	readonly module: string;
	/** The exports the later copy lacks. */
	readonly missing: ReadonlyArray<string>;
	/** The entries of the earlier and the later pass. */
	readonly passes: readonly [string, string];
}

/** What the passes of one group have written so far: each file's exports and the entries of the pass that wrote it. */
export type WrittenModules = Map<string, { readonly exports: ReadonlyArray<string>; readonly entries: string }>;

/**
 * Finds a module that two JS passes, or two declaration passes, wrote to one file where the later copy has fewer exports.
 *
 * @remarks
 * An unbundled pass trims a module to what its own entries use, so the file another pass's modules import from can lose
 * the export they need. `written` is shared by the passes of one group and keyed by `fileKey`.
 */
export const trackSharedModules = (options: {
	readonly cwd: string;
	readonly path: Path.Path;
	readonly entries: string;
	readonly written: WrittenModules;
	readonly fileKey: (fileName: string) => string;
	readonly onTrimmed: (trimmed: TrimmedModule) => void;
}): Plugin => ({
	name: "effected:shared-modules",
	generateBundle(_output, bundle) {
		for (const chunk of Object.values(bundle)) {
			if (chunk.type !== "chunk") continue;
			const key = options.fileKey(chunk.fileName);
			const earlier = options.written.get(key);
			const missing = earlier?.exports.filter((name) => !chunk.exports.includes(name)) ?? [];
			if (earlier !== undefined && missing.length > 0) {
				const id = chunk.facadeModuleId ?? chunk.moduleIds[0];
				options.onTrimmed({
					module: id === undefined ? chunk.fileName : options.path.relative(options.cwd, id),
					missing,
					passes: [earlier.entries, options.entries],
				});
			}
			options.written.set(key, { exports: chunk.exports, entries: options.entries });
		}
	},
});
