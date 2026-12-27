/**
 * Which packages a dispatch of `.github/workflows/deep-tests.yml` runs at full depth (#1415).
 *
 * @remarks
 * Prints `--project <name>` flags for `pnpm run ci:test:full`, space-separated on one line. `--packages "a,b"` names
 * the packages, refusing a name that is unknown or has no depth-aware tests; an empty or absent list means every
 * package with depth-aware tests.
 */
import { existsSync, globSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { isDepthAware } from "./test-tiers.js";

/** What the selection needs to know about one workspace package. */
export interface PackageFacts {
	readonly name: string;
	readonly hasDepthAwareTests: boolean;
}

/**
 * Every depth-aware package when `requested` is empty, and otherwise the packages it names, sorted.
 *
 * @throws When a name is not a workspace package, or names one with no depth-aware tests: a run that was asked for
 *   and would test nothing must fail, not pass.
 */
export const requestedProjects = (
	packages: ReadonlyArray<PackageFacts>,
	requested: ReadonlyArray<string>,
): ReadonlyArray<string> => {
	if (requested.length === 0) {
		return packages
			.filter((each) => each.hasDepthAwareTests)
			.map((each) => each.name)
			.sort();
	}
	const byName = new Map(packages.map((each) => [each.name, each]));
	const unknown = requested.filter((name) => !byName.has(name));
	if (unknown.length > 0) throw new Error(`not a workspace package: ${unknown.join(", ")}`);
	const empty = requested.filter((name) => byName.get(name)?.hasDepthAwareTests !== true);
	if (empty.length > 0) {
		throw new Error(
			`no depth-aware tests (.parity, .corpus or .property test files) in: ${empty.join(", ")}; nothing would run`,
		);
	}
	return [...new Set(requested)].sort();
};

/** One `--project` flag per name, space-separated, or the empty string. */
export const projectFlags = (names: ReadonlyArray<string>): string =>
	names.map((name) => `--project ${name}`).join(" ");

/** The facts of every package under `packages/`, read from disk. */
const readPackages = (root: string): ReadonlyArray<PackageFacts> =>
	readdirSync(join(root, "packages"))
		.sort()
		.flatMap((entry) => {
			const dir = join(root, "packages", entry);
			const manifestPath = join(dir, "package.json");
			if (!existsSync(manifestPath)) return [];
			const { name } = JSON.parse(readFileSync(manifestPath, "utf8")) as { readonly name?: string };
			if (name === undefined) return [];
			return [{ name, hasDepthAwareTests: globSync("__test__/**/*.test.{ts,tsx}", { cwd: dir }).some(isDepthAware) }];
		});

const main = (): void => {
	const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
	const { values: flags } = parseArgs({ options: { packages: { type: "string", default: "" } } });
	const requested = flags.packages
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name !== "");
	process.stdout.write(`${projectFlags(requestedProjects(readPackages(root), requested))}\n`);
};

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
	try {
		main();
	} catch (error) {
		process.stderr.write(`full-test-projects: ${error instanceof Error ? error.message : String(error)}\n`);
		process.exitCode = 1;
	}
}
