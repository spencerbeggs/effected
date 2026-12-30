// @module-tag int
// The built package as a consumer gets it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");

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
