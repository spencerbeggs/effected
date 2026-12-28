/**
 * The workspace packages as the module-shape gates see them, and the reading of a converted package's index.
 *
 * @remarks
 * A package is converted when its source `package.json` has the `"./*"` export: every module is then a subpath, and
 * its `src/index.ts` is a list of namespace exports and nothing else.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import * as Result from "effect/Result";
import { ROOT } from "./package-counts.js";

/** One `packages/*` with a `package.json`. */
export interface KitPackage {
	/** The package's directory, as an absolute path. */
	readonly dir: string;
	readonly name: string;
	readonly manifest: Record<string, unknown>;
	readonly converted: boolean;
}

/** Every `packages/*` with a `package.json` under `root`, the repository unless a fixture tree is named. */
export const kitPackages = (root: string = ROOT): ReadonlyArray<KitPackage> =>
	readdirSync(join(root, "packages"), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(root, "packages", entry.name))
		.filter((dir) => existsSync(join(dir, "package.json")))
		.sort()
		.map((dir) => {
			const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as Record<string, unknown>;
			const exports = manifest.exports;
			return {
				dir,
				name: String(manifest.name),
				manifest,
				converted: typeof exports === "object" && exports !== null && "./*" in exports,
			};
		});

/** The modules of `pkg` that its index leaves out on purpose, reached by subpath alone. */
export const subpathOnly = (_pkg: KitPackage): ReadonlyArray<string> => [];

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const NAMESPACE_EXPORT = /^export \* as ([A-Za-z_$][\w$]*) from "\.\/([^"/]+)\.js";$/;

/**
 * The module names of an index that holds only `export * as X from "./X.js"` lines, comments and blank lines aside;
 * otherwise the first line that is anything else.
 */
export const indexModules = (indexSource: string): Result.Result<ReadonlyArray<string>, string> => {
	const written = indexSource.split("\n");
	// A comment is blanked rather than removed, so line numbers still name the written line.
	const code = indexSource.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, " ")).split("\n");
	const modules: Array<string> = [];
	for (const [at, line] of code.entries()) {
		if (line.trim() === "") continue;
		const [, name, file] = NAMESPACE_EXPORT.exec(line.trim()) ?? [];
		if (name === undefined || name !== file) return Result.fail((written[at] ?? line).trim());
		modules.push(name);
	}
	return Result.succeed(modules);
};
