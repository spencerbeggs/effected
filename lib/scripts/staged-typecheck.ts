/**
 * The pre-commit typecheck: the root program, and the `types:check` of every package a staged file belongs to (#1487).
 *
 * @remarks
 * Silk's lint-staged preset runs one `tsc --noEmit` with the root `tsconfig.json`. That program holds the root's own
 * files and whatever package source they import, so it checked some packages and not others, and it checked them
 * under the root's compiler options, not the package's. The two gates disagreed both ways: a package edit no root
 * file reaches was never checked, and an edit the package's own `types:check` accepted could fail the hook. The root
 * `tsconfig.json` now carries the package preset's checking options, and `__test__/staged-typecheck.test.ts` holds
 * the two to each other; this module adds the packages.
 *
 * A file belongs to the nearest workspace package directory above it, so a fixture's own `package.json` never
 * claims it. A file the root owns adds nothing, since the root program always runs. A package with no
 * `types:check` script (the agent plugin's tracking package, the scratchpad) is skipped: it has no gate to agree with.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** What the owner lookup reads of a package directory's manifest. */
export interface OwnerManifest {
	readonly name?: string;
	readonly scripts?: Readonly<Record<string, string>>;
}

/** Reads `dir/package.json` from disk, or `undefined` when there is none. */
export const readManifestFromDisk = (dir: string): OwnerManifest | undefined => {
	const path = join(dir, "package.json");
	return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as OwnerManifest) : undefined;
};

/** Where the owner lookup looks: the workspace root and its package directories, all absolute. */
export interface Workspace {
	readonly root: string;
	readonly packageDirs: ReadonlyArray<string>;
	readonly read?: (dir: string) => OwnerManifest | undefined;
}

/**
 * The workspace package that owns `file`, by name, or `undefined` when the root owns it, it lies outside the root,
 * or its package has no `types:check` script.
 */
export const owningPackage = (file: string, workspace: Workspace): string | undefined => {
	const root = resolve(workspace.root);
	const absolute = resolve(file);
	const rel = relative(root, absolute);
	if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return undefined;
	const packageDirs = new Set(workspace.packageDirs.map((dir) => resolve(dir)));
	const read = workspace.read ?? readManifestFromDisk;
	for (let dir = dirname(absolute); dir !== root; dir = dirname(dir)) {
		if (!packageDirs.has(dir)) continue;
		const manifest = read(dir);
		return manifest?.scripts?.["types:check"] !== undefined ? manifest.name : undefined;
	}
	return undefined;
};

/**
 * The `turbo` arguments that typecheck `packages`, sources and tests, each with its dependencies' sources by
 * `types:check`'s `^types:check:src` edge.
 */
export const packageTypecheckArgs = (packages: ReadonlyArray<string>): ReadonlyArray<string> => [
	"turbo",
	"run",
	"types:check",
	...packages.map((name) => `--filter=${name}`),
	"--output-logs=errors-only",
];

/**
 * The commands lint-staged runs for the staged TypeScript `files`: `rootCommand` always, then one `turbo` run over
 * the owning packages when there are any.
 */
export const typecheckCommands = (
	files: ReadonlyArray<string>,
	workspace: Workspace & { readonly rootCommand: string },
): Array<string> => {
	const owners = new Set<string>();
	for (const file of files) {
		const owner = owningPackage(file, workspace);
		if (owner !== undefined) owners.add(owner);
	}
	const commands = [workspace.rootCommand];
	if (owners.size > 0) commands.push(`pnpm exec ${packageTypecheckArgs([...owners].sort()).join(" ")}`);
	return commands;
};
