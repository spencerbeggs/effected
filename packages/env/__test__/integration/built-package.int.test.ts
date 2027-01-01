// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each class across its entries, what a
// consumer of `Sgr` alone loads, and the declarations a consumer's own build emits from it. The root globalSetup
// rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"Audience",
	"CiName",
	"ColorLevel",
	"EnvOverride",
	"InnermostAgent",
	"RuntimeEnv",
	"Sgr",
	"ShellExports",
	"TerminalEnv",
];

/** The modules of types alone: each is an entry, and its namespace has no key. */
const TYPES_ONLY = new Set(["CiName", "ColorLevel"]);

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory a package's build publishes to npm, named by the build's own `targets.json`. */
const built = (name: string): string => {
	const root = join(PACKAGES, name);
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(root, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error(`${name}: the build has no npm group`);
	return join(root, npm.dir);
};

type Exports = Readonly<Record<string, { readonly import: string; readonly types: string } | string | null>>;

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("env"), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** The JavaScript file an `exports` key names. */
const fileOf = (key: string): string => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return join(built("env"), target.import);
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> =>
	(await import(/* @vite-ignore */ pathToFileURL(fileOf(key)).href)) as Record<string, unknown>;

/** Every built file a consumer of `key` loads, relative to the build. */
const loaded = (key: string): ReadonlyArray<string> =>
	ModuleGraph.walk(fileOf(key)).modules.map((file) => relative(built("env"), file));

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-env-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * links to `effect`, its only peer, and to the build of its one dependency.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built("env"), join(modules, "@effected", "env"), { recursive: true });
	symlinkSync(built("telemetry"), join(modules, "@effected", "telemetry"), "dir");
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and closes internal", () => {
		const exports = exportsOfBuild();
		for (const module of MODULES) assert.property(exports, `./${module}`);
		assert.notProperty(exports, "./*");
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("env"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("env"), copy, { recursive: true });
		rmSync(join(copy, "CiName.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./CiName: ./CiName.d.ts"]);
	});

	// `instanceof`, a schema's validation and a service key fail on a second copy of a class.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			if (TYPES_ONLY.has(name)) assert.lengthOf(members, 0, name);
			else assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const index = root as unknown as typeof import("../../src/index.js");
		const runtime = (await entry("./RuntimeEnv")) as unknown as typeof import("../../src/RuntimeEnv.js");
		const shell = (await entry("./ShellExports")) as unknown as typeof import("../../src/ShellExports.js");
		const snapshot = await Effect.runPromise(
			Effect.provide(index.RuntimeEnv.CurrentRuntimeEnv, runtime.layerFromEnv({ CLAUDECODE: "1" })),
		);
		assert.instanceOf(snapshot, index.RuntimeEnv.RuntimeEnv);
		assert.strictEqual(index.Audience.detect(snapshot), "agent");
		const refused = shell.parseResult("export A=$B");
		assert.isTrue(Result.isFailure(refused) && refused.failure instanceof index.ShellExports.ShellExportsError);
	});

	it("a consumer's inferred exports name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		assert.match(fromRoot, /audience: Effect\.Effect<Audience\.Shape, never, Audience\.Audience>;/);
		assert.match(fromRoot, /Effect<InnermostAgent\.Shape, never, InnermostAgent\.InnermostAgent>/);
		assert.match(fromRoot, /Effect<RuntimeEnv\.RuntimeEnv, never, RuntimeEnv\.CurrentRuntimeEnv>/);
		assert.match(
			fromRoot,
			/Layer<Audience\.Audience \| RuntimeEnv\.CurrentRuntimeEnv \| TerminalEnv\.TerminalEnv, never, /,
		);
		assert.match(fromRoot, /ShellExports\.ShellExportsError, never>/);
		assert.match(fromRoot, /Result<string, ShellExports\.ShellQuoteError>/);
		assert.match(fromRoot, /readonly audience: Audience\.Kind;/);
		assert.match(fromModule, /Effect<import\("@effected\/env\/RuntimeEnv"\)\.RuntimeEnv, never, CurrentRuntimeEnv>/);
		assert.match(fromModule, /Option<import\("@effected\/env\/CiName"\)\.CiName>/);
		assert.match(fromModule, /import\("@effected\/env\/ShellExports"\)\.ShellExportsError, never>/);
		assert.match(fromModule, /Effect<import\("@effected\/env\/TerminalEnv"\)\.Shape, never, TerminalEnv>/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});

describe("a consumer of Sgr alone", () => {
	// The process-table walk, agent and CI detection, the colour and hyperlink tables and the shell parser.
	const DETECTION = /InnermostAgent|RuntimeEnv|Audience|TerminalEnv|ShellExports|internal/;

	it("loads Sgr and nothing else, where a consumer of the root loads the detection", () => {
		assert.deepStrictEqual(loaded("./Sgr"), ["Sgr.js"]);
		const root = loaded(".").filter((file) => DETECTION.test(file));
		for (const file of ["InnermostAgent.js", "agentCi.js", "processTable.js"]) {
			assert.isTrue(
				root.some((found) => found.endsWith(file)),
				file,
			);
		}
	});
});
