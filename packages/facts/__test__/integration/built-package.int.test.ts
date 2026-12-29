// @module-tag int
// The built package as a consumer gets it: its export map, one class per error across its entries, and the
// declarations a consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory the package's build publishes to npm, named by the build's own `targets.json`. */
const built = (): string => {
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(PACKAGE, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error("facts: the build has no npm group");
	return join(PACKAGE, npm.dir);
};

type Exports = Readonly<Record<string, { readonly import: string; readonly types: string } | string | null>>;

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built(), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built(), target.import)).href)) as Record<string, unknown>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-facts-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and a
 * link to `effect`, its only peer.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built(), join(modules, "@effected", "facts"), { recursive: true });
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and closes internal", () => {
		const exports = exportsOfBuild();
		for (const key of ["./FactError", "./FactGraph"]) assert.property(exports, key);
		assert.notProperty(exports, "./*");
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "FactError.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./FactError: ./FactError.d.ts"]);
	});

	it("an error is one class across the built entries", async () => {
		const root = (await entry(".")) as {
			readonly FactError: Record<string, unknown>;
			readonly FactGraph: Record<string, unknown>;
		};
		for (const [namespace, names] of [
			["FactError", ["FactError", "FactCycleError"]],
			["FactGraph", ["FactGraphUsageError"]],
		] as const) {
			const module = await entry(`./${namespace}`);
			for (const name of names) {
				assert.isFunction(module[name]);
				assert.strictEqual(root[namespace][name], module[name]);
			}
		}
	});

	it("a consumer's inferred exports name the namespaces", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		// The root consumer imports no `FactError`, so the compiler names it through that module's subpath.
		assert.match(fromRoot, /import\("@effected\/facts\/FactError"\)\.FactError\b/);
		assert.match(fromRoot, /FactGraph\.FactGraph\b/);
		assert.match(fromRoot, /FactGraph\.FactGraphUsageError/);
		assert.match(fromModule, /import\("@effected\/facts\/FactGraph"\)\.FactGraph\b/);
		assert.match(fromModule, /import\("@effected\/facts\/FactError"\)\.FactError\b/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});
