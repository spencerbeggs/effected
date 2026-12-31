// @module-tag int
// The built package as a consumer gets it: its export map, what each entry imports with the three optional peers
// absent or present, one class per error across its entries, and the declarations a consumer's own build emits from it.
// The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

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

const exportsOfBuild = (): Exports =>
	json<{ readonly exports: Exports }>(join(built("markdown"), "package.json")).exports;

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
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("markdown"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

/** The three optional peers. */
type Peer = "jsonc" | "toml" | "yaml";

/** Each codec module and the one peer it needs. */
const CODECS: ReadonlyArray<readonly [module: string, peer: Peer]> = [
	["JsonFrontmatter", "jsonc"],
	["TomlFrontmatter", "toml"],
	["YamlFrontmatter", "yaml"],
];

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-markdown-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: copies of the built package and of
 * the two kit packages it depends on, and of each peer in `peers` and no other. They are copies because a link would
 * resolve its own imports from this repository, where every peer is present.
 */
const consumer = (name: string, peers: ReadonlyArray<Peer>): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@types"), { recursive: true });
	for (const kit of ["markdown", "source", "telemetry", ...peers]) {
		cpSync(built(kit), join(modules, "@effected", kit), { recursive: true });
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	symlinkSync(join(PACKAGE, "node_modules", "@types", "node"), join(modules, "@types", "node"), "dir");
	return directory;
};

/** Imports `specifier` in a fresh process inside `directory`: the export names, or what the import failed with. */
const importIn = (directory: string, specifier: string): { readonly names?: string; readonly failure?: string } => {
	const program = `const module = await import(${JSON.stringify(specifier)}); console.log(Object.keys(module).join());`;
	const run = spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
		cwd: directory,
		encoding: "utf8",
	});
	return run.status === 0 ? { names: run.stdout.trim() } : { failure: run.stderr };
};

/** The modules `module` of the build loads, transitively, as paths in the package. */
const loadedBy = (module: string): ReadonlyArray<string> =>
	ModuleGraph.walk(join(built("markdown"), module)).modules.map((file) => relative(built("markdown"), file));

/** The modules only parsing needs: the two passes, their constructs, the entity table and the parse functions. */
const isParserModule = (path: string): boolean =>
	/^internal\/(?:blocks|inlines)\//.test(path) ||
	/^internal\/(?:blockParser|blockRegistry|inlineParser|inlineRegistry|parsePass|phrasing|entities|entityMap)\.js$/.test(
		path,
	) ||
	path === "Markdown.js" ||
	path === "MarkdownDocument.js";

describe("the built package", () => {
	it("the built manifest has one key per module, none of the retired entries, and closes internal", () => {
		const exports = exportsOfBuild();
		for (const key of [
			"./Markdown",
			"./MarkdownStringify",
			"./MarkdownlintConfigFile",
			...CODECS.map(([module]) => `./${module}`),
		]) {
			assert.property(exports, key);
		}
		for (const key of ["./*", "./stringify", "./json", "./toml", "./yaml"]) assert.notProperty(exports, key);
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("markdown"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("markdown"), copy, { recursive: true });
		rmSync(join(copy, "MarkdownEdit.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./MarkdownEdit: ./MarkdownEdit.d.ts"]);
	});

	it("an error is one class across the built entries", async () => {
		const root = (await entry(".")) as { readonly Markdown: Record<string, unknown> };
		const module = await entry("./Markdown");
		assert.isFunction(module.MarkdownParseError);
		assert.strictEqual(root.Markdown.MarkdownParseError, module.MarkdownParseError);
	});

	it("with no optional peer installed, the root and every module it lists import", { timeout: 60_000 }, () => {
		const directory = consumer("no-peer", []);
		const root = importIn(directory, "@effected/markdown");
		assert.isUndefined(root.failure);
		const listed = root.names?.split(",") ?? [];
		assert.include(listed, "MarkdownFrontmatter");
		assert.include(listed, "MarkdownLint");
		assert.include(listed, "LintRules");
		for (const module of listed) {
			assert.isUndefined(importIn(directory, `@effected/markdown/${module}`).failure, module);
		}
		// The control: a codec module cannot, so the peers really are absent.
		for (const [module, peer] of CODECS) {
			assert.include(importIn(directory, `@effected/markdown/${module}`).failure, `'@effected/${peer}'`, module);
		}
		assert.notInclude(listed, "MarkdownlintConfigFile");
		assert.match(
			importIn(directory, "@effected/markdown/MarkdownlintConfigFile").failure ?? "",
			/'@effected\/(?:jsonc|yaml)'/,
		);
	});

	it("MarkdownlintConfigFile imports with the jsonc and yaml peers, and with neither alone", {
		timeout: 60_000,
	}, () => {
		const specifier = "@effected/markdown/MarkdownlintConfigFile";
		assert.include(importIn(consumer("config-jsonc", ["jsonc"]), specifier).failure, "'@effected/yaml'");
		assert.include(importIn(consumer("config-yaml", ["yaml"]), specifier).failure, "'@effected/jsonc'");
		assert.deepStrictEqual(importIn(consumer("config-both", ["jsonc", "yaml"]), specifier), {
			names: "MarkdownlintConfigError,load,read",
		});
	});

	it("each codec module imports with its own peer alone, and with no other", { timeout: 60_000 }, () => {
		for (const [, installed] of CODECS) {
			const directory = consumer(`only-${installed}`, [installed]);
			for (const [module, peer] of CODECS) {
				const result = importIn(directory, `@effected/markdown/${module}`);
				if (peer === installed) assert.deepStrictEqual(result, { names: module });
				else assert.include(result.failure, `'@effected/${peer}'`, `${module} with ${installed}`);
			}
		}
	});

	it("MarkdownStringify and MarkdownNode load no parser module", () => {
		const loaded = [...loadedBy("MarkdownStringify.js"), ...loadedBy("MarkdownNode.js")];
		assert.include(loaded, "internal/stringify.js");
		assert.deepStrictEqual(loaded.filter(isParserModule), []);
		// The control: the parse function's own module does, so the names above are the built files'.
		const parser = loadedBy("Markdown.js");
		for (const module of ["internal/blockParser.js", "internal/inlineParser.js", "internal/entityMap.js"]) {
			assert.include(parser, module);
			assert.isTrue(isParserModule(module), module);
		}
	});

	it("a consumer's inferred exports name the namespace", { timeout: 60_000 }, () => {
		const directory = consumer("types", ["yaml"]);
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /Markdown\.MarkdownParseError/);
		assert.match(fromModule, /import\("@effected\/markdown\/Markdown"\)\.MarkdownParseError/);
		assert.match(fromModule, /readonly title: string/);
		assert.match(fromModule, /import\("@effected\/markdown\/MarkdownFrontmatter"\)\.ReadError/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});
