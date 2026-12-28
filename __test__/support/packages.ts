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

/** Every string an `exports` value holds, whatever conditions it sits under. */
export const exportTargets = (value: unknown): ReadonlyArray<string> => {
	if (typeof value === "string") return [value];
	return typeof value === "object" && value !== null ? Object.values(value).flatMap(exportTargets) : [];
};

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
/** The names a module of a converted package may have: PascalCase, letters and digits only. */
export const MODULE_NAME = /^[A-Z][A-Za-z0-9]*$/;

const NAMESPACE_EXPORT = /^export \* as ([A-Z][A-Za-z0-9]*) from "\.\/([^"]+)\.js";$/;

/** A line of an index that is no namespace export: its number, from 1, and the line as written. */
export interface IndexLine {
	readonly number: number;
	readonly text: string;
}

/**
 * Reads an index of `export * as X from "./<folder>X.js"` lines, comments and blank lines aside. `folder` is empty for
 * the files beside the index, else it ends in `/`. Answers the modules named and every other line.
 */
export const readIndex = (
	indexSource: string,
	folder: string = "",
): { readonly modules: ReadonlyArray<string>; readonly others: ReadonlyArray<IndexLine> } => {
	const written = indexSource.split("\n");
	// A comment is blanked rather than removed, so line numbers still name the written line.
	const code = indexSource.replace(COMMENT, (comment) => comment.replace(/[^\n]/g, " ")).split("\n");
	const modules: Array<string> = [];
	const others: Array<IndexLine> = [];
	for (const [at, line] of code.entries()) {
		if (line.trim() === "") continue;
		const [, name, file] = NAMESPACE_EXPORT.exec(line.trim()) ?? [];
		if (name === undefined || file !== `${folder}${name}`) {
			others.push({ number: at + 1, text: (written[at] ?? line).trim() });
		} else {
			modules.push(name);
		}
	}
	return { modules, others };
};

/**
 * The module names of an index that holds only `export * as X from "./X.js"` lines, comments and blank lines aside;
 * otherwise the first line that is anything else.
 */
export const indexModules = (indexSource: string): Result.Result<ReadonlyArray<string>, string> => {
	const { modules, others } = readIndex(indexSource);
	const [other] = others;
	return other === undefined ? Result.succeed(modules) : Result.fail(other.text);
};
