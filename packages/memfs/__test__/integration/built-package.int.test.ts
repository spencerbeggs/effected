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

/** The directory the package's build publishes to npm, named by the build's own `targets.json`. */
const built = (): string => {
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(PACKAGE, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error("memfs: the build has no npm group");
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
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-memfs-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * its one peer.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built(), join(modules, "@effected", "memfs"), { recursive: true });
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module, the node entry, and closes internal", () => {
		const exports = exportsOfBuild();
		for (const key of [".", "./node", "./MemoryFileSystem"]) assert.property(exports, key);
		assert.notProperty(exports, "./*");
		assert.notProperty(exports, "./node-sync");
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "MemoryFileSystem.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./MemoryFileSystem: ./MemoryFileSystem.d.ts"]);
	});

	it("the root entry and the module entry load no node: module, and ./node does", () => {
		assert.deepStrictEqual(nodeSpecifiersFrom("index.js"), []);
		assert.deepStrictEqual(nodeSpecifiersFrom("MemoryFileSystem.js"), []);
		// The positive control: the walk follows the entry's own files to the Node modules they name.
		const behindNode = nodeSpecifiersFrom("node.js");
		assert.include(behindNode, "node/NodeSyncFileSystem.js: node:fs");
		assert.include(behindNode, "node/internal/readSeed.js: node:fs");
	});

	it("a member is one instance across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		const module = await entry("./MemoryFileSystem");
		const members = Object.entries(module);
		assert.isAbove(members.length, 0);
		for (const [member, value] of members) assert.strictEqual(root.MemoryFileSystem?.[member], value, member);
	});

	it("the node entry lists its two modules", async () => {
		const node = (await entry("./node")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(node).sort(), ["NodeDirectorySeed", "NodeSyncFileSystem"]);
		assert.isFunction(node.NodeDirectorySeed?.read);
		assert.isObject(node.NodeSyncFileSystem?.fileSystem);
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
		assert.match(fromRoot, /MemoryFileSystem\.Volume/);
		assert.match(fromRoot, /MemoryFileSystem\.Handle/);
		assert.match(fromModule, /import\("@effected\/memfs\/MemoryFileSystem"\)\.Volume/);
		assert.match(fromModule, /import\("@effected\/memfs\/MemoryFileSystem"\)\.Handle/);
		assert.match(fromNode, /import\("@effected\/memfs\/MemoryFileSystem"\)\.Seed/);
		for (const emitted of [fromRoot, fromModule, fromNode]) assert.notInclude(emitted, "internal");
	});
});
