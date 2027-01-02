// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each member across its entries, a root
// entry that loads no `node:` module, and the declarations a consumer's own build emits from it. The root
// globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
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

/**
 * The `node:` specifiers of every built `.js` file that `start` loads, itself included, following the package's own
 * relative imports, comments aside.
 */
const nodeSpecifiersFrom = (start: string): ReadonlyArray<string> => {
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
			else if (specifier.startsWith("node:")) found.push(`${relative(built(), file)}: ${specifier}`);
		}
	}
	return found.sort();
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built(), target.import)).href)) as Record<string, unknown>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-walker-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * of the two kit packages it reaches, and the one copy of Effect.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	for (const name of ["walker", "glob", "telemetry"]) {
		cpSync(builtOf(join(PACKAGE, "..", name)), join(modules, "@effected", name), { recursive: true });
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

/** The modules of the root entry, each a subpath of the same name. */
const MODULES = ["Confine", "ConfineByRegion", "Descend", "DescendSync", "Expand", "PosixPath", "SyncPort", "Walker"];

describe("the built package", () => {
	it("the built manifest has one key per module, the node entry, and closes internal", () => {
		const exports = exportsOfBuild();
		for (const key of [".", "./node", ...MODULES.map((name) => `./${name}`)]) assert.property(exports, key);
		assert.notProperty(exports, "./*");
		assert.notProperty(exports, "./node-sync");
		assert.isFalse(existsSync(join(built(), "node-sync.js")));
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "SyncPort.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./SyncPort: ./SyncPort.d.ts"]);
	});

	it("the root entry loads no node: module, and ./node does", () => {
		assert.deepStrictEqual(nodeSpecifiersFrom("index.js"), []);
		// The positive control: the walk follows the entry's own files to the Node modules they name.
		assert.deepStrictEqual(nodeSpecifiersFrom("node.js"), [
			"node/NodeSyncPort.js: node:fs",
			"node/NodeSyncPort.js: node:path",
		]);
	});

	it("a member is one instance across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			// SyncPort holds types alone, so at run time it has no member.
			if (name === "SyncPort") assert.lengthOf(members, 0);
			else assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
	});

	it("the node entry lists its one module", async () => {
		const node = (await entry("./node")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(node), ["NodeSyncPort"]);
		assert.deepStrictEqual(Object.keys(node.NodeSyncPort ?? {}).sort(), ["fileSystem", "ops", "path"]);
	});

	it("a consumer's inferred exports name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const fromRoot = output("fromRoot");
		const fromModule = output("fromModule");
		const fromNode = output("fromNode");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /Confine\.PathEscapeError/);
		assert.match(fromRoot, /Descend\.DescendError/);
		assert.match(fromModule, /import\("@effected\/walker\/Confine"\)\.PathEscapeError/);
		assert.match(fromModule, /import\("@effected\/walker\/Descend"\)\.Entry/);
		assert.match(fromNode, /import\("@effected\/walker\/SyncPort"\)\.Ops/);
		for (const emitted of [fromRoot, fromModule, fromNode]) assert.notInclude(emitted, "internal");
	});
});
