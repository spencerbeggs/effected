import { PackageExports } from "@effected/package-json";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import { BuildConfigError } from "../errors.js";
import { declarationExt } from "./ambient-dts.js";
import { resolveToTypeScript } from "./extract.js";

/**
 * An `exports` map with each source wildcard written out.
 *
 * @internal
 */
export interface WildcardExpansion {
	/** The map with one literal key per module, or the value that was passed in when it holds no source wildcard. */
	readonly exports: unknown;
	readonly expanded: boolean;
	/** Each pair of keys whose published files differ only in case, in map order. */
	readonly collisions: ReadonlyArray<readonly [string, string]>;
}

/** A `"./rules/*": "./src/rules/*.ts"` entry: `prefix` is `./rules/`, `dir` is `src/rules` and `ext` is `.ts`. */
interface SourceWildcard {
	readonly key: string;
	readonly prefix: string;
	readonly dir: string;
	readonly ext: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

/** The entry as a source wildcard, or undefined for any other, a `*` this build cannot expand included. */
const sourceWildcard = (key: string, value: unknown): SourceWildcard | undefined => {
	const prefix = /^(\.\/(?:[^*]+\/)?)\*$/.exec(key)?.[1];
	const target = typeof value === "string" ? /^\.\/(?:([^*]+)\/)?\*(\.tsx?)$/.exec(value) : null;
	if (prefix === undefined || target === null) return undefined;
	return { key, prefix, dir: target[1] ?? ".", ext: target[2] as string };
};

const wildcardsOf = (exports: unknown): ReadonlyArray<SourceWildcard> =>
	isRecord(exports) ? Object.entries(exports).flatMap(([key, value]) => sourceWildcard(key, value) ?? []) : [];

/** What the wildcard's `*` stands for in a file name, or undefined for a file that is no module of the package's API. */
const moduleName = (wildcard: SourceWildcard, fileName: string): string | undefined => {
	// A glob's `*` matches no dotfile either, and an editor's lock file is one.
	if (fileName.startsWith(".") || !fileName.endsWith(wildcard.ext)) return undefined;
	if (declarationExt(fileName) !== undefined || /\.test\.tsx?$/.test(fileName)) return undefined;
	const name = fileName.slice(0, -wildcard.ext.length);
	return wildcard.dir === "src" && name === "index" ? undefined : name;
};

const inDir = (dir: string, fileName: string): string => (dir === "." ? fileName : `${dir}/${fileName}`);

const stripDot = (path: string): string => path.replace(/^\.\//, "");

const stringsIn = (value: unknown): ReadonlyArray<string> =>
	typeof value === "string" ? [value] : isRecord(value) ? Object.values(value).flatMap(stringsIn) : [];

/** The source a manifest value names, as {@link inDir} writes one. */
const sourceOf = (value: string): string => stripDot(resolveToTypeScript(value));

const refuse = (key: string, reason: string): BuildConfigError =>
	new BuildConfigError({ path: `exports."${key}"`, reason });

/** The literal key and source of every module a wildcard publishes, sorted by key. */
const expandOne = (
	wildcard: SourceWildcard,
	exports: Record<string, unknown>,
	files: ReadonlyArray<string>,
	keyBySource: Map<string, string>,
	programs: ReadonlySet<string>,
): ReadonlyArray<readonly [string, string]> => {
	const { key, prefix, dir, ext } = wildcard;
	const names = files.map(stripDot).flatMap((file) => {
		const slash = file.lastIndexOf("/");
		const inside = (slash === -1 ? "." : file.slice(0, slash)) === dir;
		return (inside ? moduleName(wildcard, file.slice(slash + 1)) : undefined) ?? [];
	});
	if (names.length === 0) {
		throw refuse(key, `"${exports[key]}" matches no module. A wildcard publishes the files directly in its directory`);
	}
	return names.sort().flatMap((name) => {
		const source = inDir(dir, `${name}${ext}`);
		const subpath = `${prefix}${name}`;
		const owner = keyBySource.get(source);
		if (owner !== undefined) {
			if (!owner.includes("*")) return [];
			throw refuse(
				key,
				`"./${source}" is already published by the wildcard "${owner}"; the build emits one entry per source`,
			);
		}
		// Node's own rule for the key that answers a subpath: a literal one, else the most specific pattern.
		const answer = PackageExports.resolveResult({ exports }, subpath);
		if (Result.isFailure(answer)) {
			if (answer.failure.reason === "packagePathNotExported") return [];
			throw refuse(key, `"./${source}" cannot be published as "${subpath}": ${answer.failure.message}`);
		}
		if (answer.success.key !== key) return [];
		if (name.endsWith(".json")) {
			throw refuse(
				key,
				`"./${source}" cannot be published as "${subpath}": the build reads a ".json" key as a data file`,
			);
		}
		if (!/^\p{Lu}/u.test(name)) {
			const internal = `"./${inDir(dir, "internal/")}"`;
			if (programs.has(source)) {
				throw refuse(
					key,
					`"./${source}" is the source of a bin or an exe, and the wildcard would publish it as a module too. Keep it out with "${subpath}": null, or move it to ${internal}. To publish it all the same, give it an explicit key: "${subpath}": "./${source}"`,
				);
			}
			// A barrel is the folder's own subpath.
			const explicit = name === "index" ? prefix.slice(0, -1) : subpath;
			throw refuse(
				key,
				`"./${source}" does not start with an uppercase letter, so it is no module to publish by wildcard. Move it to ${internal}, or give it an explicit key: "${explicit}": "./${source}"`,
			);
		}
		keyBySource.set(source, key);
		return [[subpath, `./${source}`] as const];
	});
};

/** Pairs the keys whose files are one on a case-insensitive file system. `.` is published as `index`. */
const caseCollisions = (exports: unknown): ReadonlyArray<readonly [string, string]> => {
	const seen = new Map<string, string>();
	return Object.entries(isRecord(exports) ? exports : {}).flatMap(([key, value]) => {
		// A null key publishes no file, and `"./Index": null` is how to keep `src/Index.ts` from meeting the root.
		if (value === null) return [];
		const output = key === "." ? "./index" : key;
		const first = seen.get(output.toLowerCase());
		if (first === undefined) seen.set(output.toLowerCase(), key);
		return first === undefined ? [] : [[first, key] as const];
	});
};

/**
 * Writes out every source wildcard of an `exports` map, such as `"./*": "./src/*.ts"`: one literal key per module
 * directly in the directory, sorted, at the wildcard's position.
 *
 * @remarks
 * `src/index.ts`, declaration files, tests and dotfiles are no modules. A module is left out when an explicit key names
 * its source, and when Node would answer its subpath by another key, so `"./Draft": null` keeps `src/Draft.ts` private.
 * A `*` matches one or more characters: `"./Draft*": null` covers `src/DraftVault.ts` and not `src/Draft.ts`.
 * Only a bare string with one `*` in place of a whole file name, under a key whose last segment is `*`, is expanded. Any
 * other `*` stays as written, for the manifest transform to refuse or pass through.
 *
 * Throws {@link BuildConfigError} for a wildcard that matches no module, for a module whose name does not start with an
 * uppercase letter, for a source two wildcards publish, and for two keys of an expanded map whose files differ only in
 * case.
 *
 * @param files - The package's files, relative to it and `/`-separated. Only those in a wildcard's directory matter.
 * @param programs - The manifest's `bin` and the exe sources, whose refusal names a null key.
 *
 * @internal
 */
export const expandWildcardExports = (
	exports: unknown,
	files: ReadonlyArray<string>,
	programs: ReadonlyArray<unknown> = [],
): WildcardExpansion => {
	const wildcards = new Map(wildcardsOf(exports).map((wildcard) => [wildcard.key, wildcard]));
	if (!isRecord(exports) || wildcards.size === 0) {
		return { exports, expanded: false, collisions: caseCollisions(exports) };
	}
	const keyBySource = new Map(
		Object.entries(exports).flatMap(([key, value]) =>
			key.includes("*") ? [] : stringsIn(value).map((target) => [sourceOf(target), key] as const),
		),
	);
	const programSources = new Set(programs.flatMap(stringsIn).map(sourceOf));
	const next = Object.fromEntries(
		Object.entries(exports).flatMap(([key, value]): ReadonlyArray<readonly [string, unknown]> => {
			const wildcard = wildcards.get(key);
			return wildcard === undefined ? [[key, value]] : expandOne(wildcard, exports, files, keyBySource, programSources);
		}),
	);
	const collisions = caseCollisions(next);
	const [collision] = collisions;
	if (collision !== undefined) {
		throw refuse(
			collision[1],
			`its files and those of "${collision[0]}" differ only in case, so they would be one on a case-insensitive file system. Rename one`,
		);
	}
	return { exports: next, expanded: true, collisions };
};

/**
 * {@link expandWildcardExports} over the package at `cwd`. It lists only the directories the wildcards name, so a map
 * with none reads nothing. A module that is a link is refused: the tools read the file it leads to, under that file's
 * own path, and publish nothing under the module's.
 *
 * @internal
 */
export const readWildcardExports: (
	cwd: string,
	exports: unknown,
	programs?: ReadonlyArray<unknown>,
) => Effect.Effect<
	WildcardExpansion,
	BuildConfigError | PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path
> = Effect.fnUntraced(function* (cwd: string, exports: unknown, programs: ReadonlyArray<unknown> = []) {
	const fs = yield* FileSystem.FileSystem;
	const { join, relative } = yield* Path.Path;
	const files = new Set<string>();
	for (const wildcard of wildcardsOf(exports)) {
		const names = yield* fs.readDirectory(join(cwd, wildcard.dir)).pipe(
			// The wildcard then matches no module, which names the mistake better.
			Effect.catchIf(
				(e) => e.reason._tag === "NotFound",
				() => Effect.succeed([]),
			),
		);
		for (const name of names) {
			if (moduleName(wildcard, name) === undefined) continue;
			// The stat follows a link. A dangling one fails the build: skipped, its module would vanish from the package.
			if ((yield* fs.stat(join(cwd, wildcard.dir, name))).type === "File") files.add(inDir(wildcard.dir, name));
		}
	}
	const expansion = yield* Effect.try({
		try: () => expandWildcardExports(exports, [...files], programs),
		// `expandWildcardExports` throws nothing else.
		catch: (error) => error as BuildConfigError,
	});
	if (!expansion.expanded) return expansion;
	// The package itself may be reached through a link.
	const root = yield* fs.realPath(cwd);
	for (const [key, source] of Object.entries(expansion.exports as Record<string, unknown>)) {
		if (typeof source !== "string" || key in (exports as object)) continue;
		const real = yield* fs.realPath(join(cwd, source));
		if (real === join(root, source)) continue;
		return yield* refuse(
			key,
			`"${source}" is a link to "${relative(root, real)}", and the build cannot publish a module through one. Put the module itself there, or one that re-exports it`,
		);
	}
	return expansion;
});
