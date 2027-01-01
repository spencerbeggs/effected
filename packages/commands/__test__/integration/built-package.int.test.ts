// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each member across its entries, and the
// declarations a consumer's own build emits from it. What each entry may load is `entrypoints.test.ts`'s. The root
// globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory the build of the package in `directory` publishes to npm, named by the build's own `targets.json`. */
const builtOf = (directory: string): string => {
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(directory, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error(`${directory}: the build has no npm group`);
	return join(directory, npm.dir);
};

const built = (): string => builtOf(PACKAGE);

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
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-commands-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * of the two kit packages it reaches, and the one copy of Effect.
 */
const consumer = (name: string): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	for (const dependency of ["commands", "source", "telemetry"]) {
		cpSync(builtOf(join(PACKAGE, "..", dependency)), join(modules, "@effected", dependency), { recursive: true });
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

/** The modules of the root entry, each a subpath of the same name. */
const MODULES = [
	"CommandError",
	"ExecutableLookup",
	"LocalExec",
	"ModuleImport",
	"OutputVeil",
	"PrebuiltBinary",
	"Redaction",
	"Retry",
	"Run",
	"RunOnce",
	"Tool",
	"ToolDiscovery",
	"ToolDiscoverySync",
];

/** Compiles the consumer in `directory` as its own build would, and answers the compiler's exit and text. */
const compile = (directory: string) =>
	spawnSync(TSC, ["--project", join(directory, "tsconfig.json"), "--pretty", "false"], {
		cwd: directory,
		encoding: "utf8",
	});

describe("the built package", () => {
	it("the built manifest has one key per module and the special entries, and closes internal", () => {
		const exports = exportsOfBuild();
		assert.deepStrictEqual(
			Object.keys(exports).sort(),
			[
				".",
				"./node",
				"./testing",
				"./node-bounded",
				...MODULES.map((name) => `./${name}`),
				"./internal/*",
				"./package.json",
			].sort(),
		);
		assert.strictEqual(exports["./internal/*"], null);
		assert.isFalse(existsSync(join(built(), "node-sync.js")));
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "Run.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./Run: ./Run.d.ts"]);
	});

	// `instanceof` fails on a second copy of a class, so the error a module raises has to be the one the root exports.
	it("a member is one instance across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
	});

	it("the special entries list their own modules, and no module of the root", async () => {
		assert.deepStrictEqual(Object.keys(await entry("./node")).sort(), [
			"ModuleResolver",
			"NodePrebuiltBinary",
			"NodeRunOnce",
			"NodeToolDiscoverySync",
		]);
		assert.deepStrictEqual(Object.keys(await entry("./testing")), ["ScriptedSpawner"]);
		assert.deepStrictEqual(Object.keys(await entry("./node-bounded")), ["runBounded"]);
	});
});

describe("a consumer of the built package", () => {
	it("infers exports that name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer("types");
		const compiled = compile(directory);
		assert.strictEqual(compiled.status, 0, `${compiled.stdout}${compiled.stderr}`);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const fromRoot = output("fromRoot");
		const fromModule = output("fromModule");
		const fromNode = output("fromNode");
		const fromTesting = output("fromTesting");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /<Run\.CommandOutput, Run\.CollectError, /);
		assert.match(fromRoot, /failed: CommandError\.CommandFailedError/);
		assert.match(fromRoot, /<ToolDiscovery\.ResolvedTool, ToolDiscovery\.ToolResolutionFailure, /);
		assert.match(fromModule, /import\("@effected\/commands\/Run"\)\.TextError/);
		assert.match(fromModule, /import\("@effected\/commands\/LocalExec"\)\.ParsedInvocation/);
		assert.match(fromNode, /Option<unknown>, ModuleResolver\.ModuleLoadError/);
		assert.match(fromNode, /import\("@effected\/commands\/PrebuiltBinary"\)\.PrebuiltHost/);
		assert.match(fromTesting, /spawner: ScriptedSpawner\.ScriptedSpawner/);
		for (const emitted of [fromRoot, fromModule, fromNode, fromTesting]) assert.notInclude(emitted, "internal");
	});

	// A special entry's modules have no subpath, so a file that does not import the namespace cannot name their types.
	it("names a type of a special entry only where the file uses its namespace", { timeout: 60_000 }, () => {
		const directory = consumer("inferred");
		const source = (...lines: ReadonlyArray<string>) =>
			['import { optional } from "./fromNode.js";', 'import { spawner } from "./fromTesting.js";', ...lines].join("\n");
		writeFileSync(
			join(directory, "src", "inferred.ts"),
			source("export const again = spawner;", "export const loaded = optional;"),
		);
		writeFileSync(
			join(directory, "src", "annotated.ts"),
			source(
				'import type { ModuleResolver } from "@effected/commands/node";',
				'import type { ScriptedSpawner } from "@effected/commands/testing";',
				'import type { Effect, Option } from "effect";',
				"export const again: ScriptedSpawner.ScriptedSpawner = spawner;",
				"export const loaded: Effect.Effect<Option.Option<unknown>, ModuleResolver.ModuleLoadError> = optional;",
			),
		);
		const found = [...compile(directory).stdout.matchAll(/^src\/(\w+)\.ts\((\d+),\d+\): error (TS\d+)/gm)].map(
			([, file, line, code]) => `${file}:${line} ${code}`,
		);
		assert.deepStrictEqual(found.sort(), ["inferred:3 TS2883", "inferred:4 TS2883"]);
	});
});
