import type { Path } from "effect";
import type { Plugin } from "rolldown";
import { packageNameOf } from "../dts/bundled-siblings.js";

/** A declaration file. */
const DECLARATION_FILE = /\.d\.[cm]?ts$/;

/** The package an id under a `node_modules` belongs to, by its innermost one, so a pnpm store path names the package. */
const installedPackageOf = (segments: ReadonlyArray<string>): string | undefined => {
	const at = segments.lastIndexOf("node_modules");
	return at === -1 ? undefined : packageNameOf(segments.slice(at + 1).join("/"));
};

/**
 * Keeps the per-module declaration pass to declarations.
 *
 * @remarks
 * Under a `cjs` format tsdown builds the JavaScript beside the `.d.cts`. The JS pass has already written those files
 * from every entry, bins and path-only files included, while this pass knows only the entries that declare something
 * and would write them again trimmed to those. So every chunk that is not a declaration file is dropped, first of all
 * the pass's plugins, and none of them sees it.
 *
 * @param onInlined - Told each installed package whose declarations the pass would write into the package's own tree.
 */
export const declarationsOnly = (cwd: string, path: Path.Path, onInlined: (packageName: string) => void): Plugin => ({
	name: "effected:declarations-only",
	generateBundle(_output, bundle) {
		for (const [fileName, chunk] of Object.entries(bundle)) {
			if (chunk.type !== "chunk") continue;
			if (!DECLARATION_FILE.test(fileName)) {
				delete bundle[fileName];
				continue;
			}
			for (const id of chunk.moduleIds) {
				const name = installedPackageOf(path.relative(cwd, id).split(path.sep));
				if (name !== undefined) onInlined(name);
			}
		}
	},
});

/** A module two JS passes wrote to one file, where the later copy lost an export of the earlier. */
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
 * Finds a module that two JS passes wrote to one file where the later copy has fewer exports.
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
