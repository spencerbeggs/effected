/**
 * The special entries of a converted package, `./node`, `./bun` and `./testing`: what each must list, what its modules
 * may be named, and who may import what sits behind it.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { KitPackage } from "./packages.js";
import { exportTargets, readIndex } from "./packages.js";
import { isModule, loadedSpecifiers, moduleFiles, sourceFiles } from "./reach.js";

/** The special entries, each also the name of its folder in `src/`. */
export const ENTRIES = ["node", "bun", "testing"] as const;
type Entry = (typeof ENTRIES)[number];

/** The prefix a module behind a runtime entry takes to stand apart from a main module of its name. */
const PREFIX: Readonly<Partial<Record<Entry, string>>> = { node: "Node", bun: "Bun" };

/** Package name, then export key, then why that key stays beside the runtime entry it is named after. */
export type KeptEntries = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** The one `./node-*` or `./bun-*` entry a converted package keeps. */
export const KEPT_ENTRIES: KeptEntries = {
	"@effected/commands": {
		"./node-bounded":
			"it must load without importing Effect, which ./node cannot promise: an import of ./node loads every module behind it",
	},
};

/** A key named after a runtime entry, whose first group is the entry. */
const PREFIXED_KEY = /^\.\/(node|bun)-/;

/** The names of the module files directly in `dir`. */
const moduleNames = (dir: string): ReadonlyArray<string> => moduleFiles(dir).map(({ name }) => name);

/**
 * Whether `target`, an import resolved to an absolute path, is an entry file or sits in an entry's folder. The entry
 * file is the door to everything behind it, so reaching it is reaching them.
 */
const isBehindEntry = (src: string, target: string): boolean => {
	const [top = "", ...rest] = relative(src, target).split(sep);
	const name = rest.length > 0 ? top : top.replace(/\.[cm]?[jt]sx?$/, "");
	return ENTRIES.some((entry) => entry === name);
};

/**
 * What is wrong with the special entries of `pkg`, one message each. Only a converted package is read.
 *
 * @remarks
 * An import is read as the reach gates read one: a type-only statement is erased, so it is none, and an `import()` of a
 * string literal is one. One of the package's own name is read as the path in `src/` it stands for. Every source file
 * is held but the entry files and what sits in their folders, whether or not the manifest has the entry's key. A
 * `./node-*` or `./bun-*` key that publishes something is a problem unless `kept` names it for this package.
 */
export const specialEntryProblems = (pkg: KitPackage, kept: KeptEntries = KEPT_ENTRIES): ReadonlyArray<string> => {
	if (!pkg.converted) return [];
	const src = join(pkg.dir, "src");
	const exports = pkg.manifest.exports as Readonly<Record<string, unknown>>;
	const entries = ENTRIES.filter((entry) => (exports[`./${entry}`] ?? null) !== null);
	const mainModules = new Set(moduleNames(src));
	const problems: Array<string> = [];
	/** The namespaces each entry lists, for an entry whose file could be read. */
	const namespaces = new Map<Entry, ReadonlyArray<string>>();

	for (const [key, value] of Object.entries(exports)) {
		const runtime = PREFIXED_KEY.exec(key)?.[1];
		if (runtime !== undefined && value !== null && kept[pkg.name]?.[key] === undefined) {
			problems.push(`${pkg.name}: "${key}" is an entry beside ./${runtime}; put its modules behind ./${runtime}`);
		}
		for (const entry of ENTRIES) {
			if (key === `./${entry}`) continue;
			const targets = exportTargets(value);
			if (targets.some((target) => target.startsWith(`./src/${entry}/`))) {
				problems.push(`${pkg.name}: "${key}" publishes a file behind ./${entry}`);
			}
			if (targets.some((target) => target.replace(/\.[cm]?[jt]sx?$/, "") === `./src/${entry}`)) {
				problems.push(`${pkg.name}: "${key}" publishes the file of ./${entry}; only that key may`);
			}
		}
	}

	for (const entry of ENTRIES) {
		const folder = join(src, entry);
		if (!existsSync(folder)) continue;
		const modules = new Set(moduleFiles(folder).map(({ file }) => file));
		for (const each of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
			const path = join(folder, each.name);
			if (each.isDirectory()) {
				if (each.name === "internal") continue;
				problems.push(
					`${pkg.name}: src/${entry}/${each.name}/ is a folder; src/${entry}/ holds its modules and internal/ alone`,
				);
			} else if (isModule(path) && !modules.has(path)) {
				problems.push(
					`${pkg.name}: src/${entry}/${each.name} is no module file; name it in PascalCase with a .ts or .tsx extension, or move it to src/${entry}/internal/`,
				);
			}
		}
	}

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

	for (const file of sourceFiles(src)) {
		if (isBehindEntry(src, file)) continue;
		for (const specifier of loadedSpecifiers(readFileSync(file, "utf8"), { dynamic: true })) {
			const own = specifier.startsWith(`${pkg.name}/`);
			if (!own && !specifier.startsWith(".")) continue;
			const target = own ? join(src, specifier.slice(pkg.name.length)) : resolve(dirname(file), specifier);
			if (!isBehindEntry(src, target)) continue;
			const from = relative(pkg.dir, file).split(sep).join("/");
			problems.push(`${pkg.name}: ${from} imports ${specifier}, which is behind a special entry`);
		}
	}
	return problems;
};

/** The exceptions in `kept` that no converted package of `packages` uses, each as `<package> <key>`. */
export const staleKeptEntries = (
	packages: ReadonlyArray<KitPackage>,
	kept: KeptEntries = KEPT_ENTRIES,
): ReadonlyArray<string> =>
	Object.entries(kept).flatMap(([name, keys]) => {
		const pkg = packages.find((each) => each.name === name && each.converted);
		const exports = (pkg?.manifest.exports ?? {}) as Readonly<Record<string, unknown>>;
		return Object.keys(keys)
			.filter((key) => (exports[key] ?? null) === null)
			.map((key) => `${name} ${key}`);
	});
