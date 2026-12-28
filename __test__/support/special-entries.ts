/**
 * The special entries of a converted package, `./node`, `./bun` and `./testing`: what each must list, what its modules
 * may be named, and who may import what sits behind it.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { KitPackage } from "./packages.js";
import { MODULE_NAME, readIndex } from "./packages.js";
import { isModule, loadedSpecifiers, sourceCandidates } from "./reach.js";

/** The special entries, each also the name of its folder in `src/`. */
export const ENTRIES = ["node", "bun", "testing"] as const;
type Entry = (typeof ENTRIES)[number];

/** The prefix a module behind a runtime entry takes to stand apart from a main module of its name. */
const PREFIX: Readonly<Partial<Record<Entry, string>>> = { node: "Node", bun: "Bun" };

/** The names of the module files directly in `dir`, none when there is no such folder. */
const moduleNames = (dir: string): ReadonlyArray<string> => {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true })
		.filter((entry) => !entry.isDirectory())
		.flatMap((entry) => {
			const name = /^(.+)\.tsx?$/.exec(entry.name)?.[1];
			return name !== undefined && MODULE_NAME.test(name) ? [name] : [];
		})
		.sort();
};

/** Each file of `src/` that belongs to the main entry: those directly in it, and all of `internal/`. */
const mainFiles = (src: string): ReadonlyArray<string> => {
	const files = (dir: string, deep: boolean): ReadonlyArray<string> =>
		existsSync(dir)
			? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
					const path = join(dir, entry.name);
					if (entry.isDirectory()) return deep ? files(path, deep) : [];
					return isModule(path) ? [path] : [];
				})
			: [];
	return [...files(src, false), ...files(join(src, "internal"), true)].sort();
};

/**
 * What is wrong with the special entries of `pkg`, one message each. Only a converted package is read.
 *
 * @remarks
 * An import is read as the reach gates read one: a type-only statement is erased, so it is none, and an `import()` of a
 * string literal is one.
 */
export const specialEntryProblems = (pkg: KitPackage): ReadonlyArray<string> => {
	if (!pkg.converted) return [];
	const src = join(pkg.dir, "src");
	const exports = pkg.manifest.exports as Readonly<Record<string, unknown>>;
	const entries = ENTRIES.filter((entry) => (exports[`./${entry}`] ?? null) !== null);
	const mainModules = new Set(moduleNames(src));
	const problems: Array<string> = [];
	/** The namespaces each entry lists, for an entry whose file could be read. */
	const namespaces = new Map<Entry, ReadonlyArray<string>>();

	for (const entry of entries) {
		const files = moduleNames(join(src, entry));
		const prefix = PREFIX[entry];
		if (prefix !== undefined) {
			for (const name of files.filter((each) => mainModules.has(each))) {
				problems.push(
					`${pkg.name}: src/${entry}/${name}.ts has the name of a main module; give it the ${prefix} prefix`,
				);
			}
		}
		if (exports[`./${entry}`] !== `./src/${entry}.ts`) {
			problems.push(`${pkg.name}: "./${entry}" must be "./src/${entry}.ts"`);
			continue;
		}
		const { modules, others } = readIndex(readFileSync(join(src, `${entry}.ts`), "utf8"), `${entry}/`);
		for (const { number } of others) {
			problems.push(`${pkg.name}: src/${entry}.ts line ${number} is not an "export * as" line`);
		}
		// What an index with another kind of line lists is not known.
		if (others.length > 0) continue;
		namespaces.set(entry, modules);
		for (const name of files.filter((each) => !modules.includes(each))) {
			problems.push(`${pkg.name}: src/${entry}.ts does not list ${name}`);
		}
		for (const name of modules.filter((each) => !files.includes(each))) {
			problems.push(`${pkg.name}: src/${entry}.ts lists ${name}, which has no file`);
		}
	}

	const node = namespaces.get("node");
	const bun = namespaces.get("bun");
	if (node !== undefined && bun !== undefined) {
		for (const name of node) {
			if (bun.includes(name) || bun.includes(name.replace(/^Node/, "Bun"))) continue;
			problems.push(`${pkg.name}: ./bun has no twin of ${name}`);
		}
	}

	const entryFiles = new Set(entries.map((entry) => join(src, `${entry}.ts`)));
	for (const file of mainFiles(src)) {
		if (entryFiles.has(file)) continue;
		for (const specifier of loadedSpecifiers(readFileSync(file, "utf8"), { dynamic: true })) {
			if (!specifier.startsWith(".")) continue;
			const target = resolve(dirname(file), specifier);
			const [top, ...rest] = relative(src, target).split(sep);
			const behind = rest.length > 0 && entries.some((entry) => entry === top);
			// The entry file is the door to everything behind it, so reaching it is reaching them.
			if (!behind && !sourceCandidates(target).some((path) => entryFiles.has(path))) continue;
			const from = relative(pkg.dir, file).split(sep).join("/");
			problems.push(`${pkg.name}: ${from} imports ${specifier}, which is behind a special entry`);
		}
	}
	return problems;
};
