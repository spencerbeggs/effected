// @module-tag int
// The built package as a consumer gets it: its export map, a root entry that names no SQLite driver and runs without
// one, one instance of each error across its entries, and the declarations a consumer's own build emits from it. The
// root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");
const DRIVER = "@effect/sql-sqlite-node";

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory the package's build publishes to npm, named by the build's own `targets.json`. */
const built = (): string => {
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(PACKAGE, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error("store: the build has no npm group");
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

/**
 * The specifiers of every built `.js` file that `start` loads, itself included, following the package's own relative
 * imports, comments aside.
 */
const specifiersFrom = (start: string): ReadonlyArray<string> => {
	const seen = new Set<string>();
	const found: Array<string> = [];
	const pending = [join(built(), start)];
	while (pending.length > 0) {
		const file = pending.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		for (const [, specifier] of code.matchAll(/\b(?:from|import)\s*\(?\s*["'`]([^"'`]+)["'`]/g)) {
			if (specifier === undefined) continue;
			if (specifier.startsWith(".")) pending.push(join(dirname(file), specifier));
			else found.push(`${relative(built(), file)}: ${specifier}`);
		}
	}
	return found.sort();
};

/** Those of {@link specifiersFrom} that name the SQLite driver or a module of Node's. */
const runtimeSpecifiersFrom = (start: string): ReadonlyArray<string> =>
	specifiersFrom(start).filter((found) => found.includes(`: ${DRIVER}`) || found.includes(": node:"));

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built(), target.import)).href)) as Record<string, unknown>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-store-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install gives it: a copy of the built package and of its
 * one kit dependency, and its required peer. The SQLite driver is linked only where `driver` says so.
 */
const consumer = (name: string, options: { readonly driver: boolean }): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	mkdirSync(join(modules, "@effect"), { recursive: true });
	cpSync(built(), join(modules, "@effected", "store"), { recursive: true });
	cpSync(join(PACKAGE, "..", "telemetry", "dist", "prod", "npm", "pkg"), join(modules, "@effected", "telemetry"), {
		recursive: true,
	});
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	if (options.driver) {
		symlinkSync(
			join(PACKAGE, "node_modules", "@effect", "sql-sqlite-node"),
			join(modules, "@effect", "sql-sqlite-node"),
			"dir",
		);
	}
	return directory;
};

/** Runs `file` of the consumer at `directory` as an unbundled Node program. */
const run = (directory: string, file: string) =>
	spawnSync(process.execPath, [file], { cwd: directory, encoding: "utf8" });

describe("a consumer with no SQLite driver installed", () => {
	it("imports the root and builds a Store over its own SqlClient", { timeout: 30_000 }, () => {
		const program = run(consumer("without-driver", { driver: false }), "storeAlone.js");
		assert.strictEqual(program.status, 0, program.stderr);
		assert.deepStrictEqual(JSON.parse(program.stdout), { statements: 4, status: [] });
	});
});

describe("the entries that open SQLite", () => {
	it("build their layers where the driver is installed", { timeout: 30_000 }, () => {
		const program = run(consumer("with-driver", { driver: true }), "overDriver.js");
		assert.strictEqual(program.status, 0, program.stderr);
		assert.deepStrictEqual(JSON.parse(program.stdout), { node: 1, testing: 1 });
	});

	it("name the driver where it is missing", { timeout: 30_000 }, () => {
		const program = run(consumer("node-without-driver", { driver: false }), "overDriver.js");
		assert.notStrictEqual(program.status, 0);
		assert.include(program.stderr, "Cannot find package '@effect/sql-sqlite-node'");
	});
});

describe("the built package", () => {
	it("the built manifest has one key per module, the two special entries, and closes internal", () => {
		assert.deepStrictEqual(Object.keys(exportsOfBuild()).sort(), [
			".",
			"./SqlCache",
			"./Store",
			"./Utf8Bytes",
			"./internal/*",
			"./node",
			"./package.json",
			"./testing",
		]);
		assert.strictEqual(exportsOfBuild()["./internal/*"], null);
	});

	it("declares the driver as an optional peer and not as a dependency", () => {
		const manifest = json<{
			readonly dependencies: Readonly<Record<string, string>>;
			readonly peerDependencies: Readonly<Record<string, string>>;
			readonly peerDependenciesMeta: Readonly<Record<string, unknown>>;
		}>(join(built(), "package.json"));
		assert.notProperty(manifest.dependencies, DRIVER);
		assert.property(manifest.peerDependencies, DRIVER);
		assert.deepStrictEqual(manifest.peerDependenciesMeta[DRIVER], { optional: true });
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "Store.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./Store: ./Store.d.ts"]);
	});

	it("the root names no SQLite driver and no node: module, and the entries behind it do", () => {
		assert.deepStrictEqual(runtimeSpecifiersFrom("index.js"), []);
		// The positive controls: the walk follows an entry's own files to the driver.
		assert.deepStrictEqual(
			runtimeSpecifiersFrom("node.js").filter((found) => found.includes(DRIVER)),
			["internal/sqlite.js: @effect/sql-sqlite-node/SqliteClient"],
		);
		assert.deepStrictEqual(runtimeSpecifiersFrom("testing.js"), [
			"internal/sqlite.js: @effect/sql-sqlite-node/SqliteClient",
		]);
	});

	it("an error is one class whichever entry reaches it", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		const store = await entry("./Store");
		const cache = await entry("./SqlCache");
		for (const name of ["StoreError", "StoreMigrationError"]) assert.strictEqual(root.Store?.[name], store[name], name);
		assert.strictEqual(root.SqlCache?.CacheError, cache.CacheError);

		// The Node entry's own failure is an instance of the root's class.
		const node = (await entry("./node")) as {
			readonly NodeStore: {
				readonly layer: (options: object) => Layer.Layer<unknown, unknown>;
			};
		};
		const filename = join(scratch, "absent", "state.db");
		const failure = await Effect.runPromise(
			Effect.flip(Effect.provide(Effect.void, node.NodeStore.layer({ filename, migrations: [] }))),
		);
		assert.instanceOf(failure, store.StoreError as new () => unknown);
	});

	it("a consumer's inferred exports name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer("types", { driver: true });
		const compiled = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(compiled.status, 0, `${compiled.stdout}${compiled.stderr}`);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const fromRoot = output("fromRoot");
		const fromModule = output("fromModule");
		const fromNode = output("fromNode");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /readonly Store\.MigrationStatus\[\], Store\.StoreError, Store\.Store>/);
		assert.match(fromRoot, /SqlCache\.Hit<string>/);
		assert.match(fromModule, /import\("@effected\/store\/SqlCache"\)\.SqlCache/);
		assert.match(fromModule, /import\("@effected\/store\/Store"\)\.Migration/);
		assert.match(fromNode, /import\("@effected\/store\/SqlCache"\)\.CacheError/);
		assert.match(fromNode, /import\("@effected\/store\/Store"\)\.StoreMigrationError/);
		for (const emitted of [fromRoot, fromModule, fromNode]) assert.notInclude(emitted, "internal");
	});
});
