// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each function across its entries, and the
// declarations a consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"ByteOrderMark",
	"EditDistance",
	"LineDiff",
	"LineEnding",
	"LineIndex",
	"LineSplitter",
	"SourceDiagnostic",
	"SourceIndex",
	"SourcePosition",
	"SourceRange",
	"SourceSpan",
	"TerminalText",
];
/** The modules of types alone, whose built JavaScript exports nothing. */
const TYPE_ONLY = new Set(["SourceDiagnostic", "SourceIndex", "SourcePosition", "SourceRange", "SourceSpan"]);

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory the package's build publishes to npm, named by the build's own `targets.json`. */
const built = (): string => {
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(PACKAGE, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error("source: the build has no npm group");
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

/** Each specifier a `.js` file under `directory` imports, comments aside, that is not one of the package's own files. */
const outsideImports = (directory: string): ReadonlyArray<string> =>
	readdirSync(directory, { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".js"))
		.flatMap((file) => {
			const code = readFileSync(join(directory, file), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
			return [...code.matchAll(/\b(?:from|import)\s*\(?\s*["'`]([^"'`]+)["'`]/g)]
				.map(([, specifier]) => specifier as string)
				.filter((specifier) => !specifier.startsWith("."))
				.map((specifier) => `${file}: ${specifier}`);
		});

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built(), target.import)).href)) as Record<string, unknown>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-source-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package, which
 * has no dependency or peer.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built(), join(modules, "@effected", "source"), { recursive: true });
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
		assert.deepStrictEqual(missingTargets(built(), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built(), copy, { recursive: true });
		rmSync(join(copy, "LineIndex.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./LineIndex: ./LineIndex.d.ts"]);
	});

	it("the built package has no dependency, and imports no node: module or other package", () => {
		const manifest = json<Readonly<Record<string, unknown>>>(join(built(), "package.json"));
		for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
			assert.isUndefined(manifest[field], field);
		}
		assert.deepStrictEqual(outsideImports(built()), []);
		const copy = join(scratch, "with-an-import");
		cpSync(built(), copy, { recursive: true });
		writeFileSync(
			join(copy, "Foreign.js"),
			'/* from "x" */\nimport "node:fs";\nexport { x } from "effect/Effect";\nimport("node:os");\n',
		);
		assert.deepStrictEqual(
			outsideImports(copy).filter((found) => found.startsWith("Foreign.js")),
			["Foreign.js: node:fs", "Foreign.js: effect/Effect", "Foreign.js: node:os"],
		);
	});

	it("a function or class is one instance across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		for (const name of MODULES) {
			const module = await entry(`./${name}`);
			const members = Object.entries(module);
			if (TYPE_ONLY.has(name)) assert.strictEqual(members.length, 0, name);
			else assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
	});

	it("a text built by one entry is an instance of the other's class", async () => {
		const root = (await entry(".")) as { readonly LineIndex: { readonly make: (text: string) => object } };
		const module = (await entry("./LineIndex")) as { readonly LineIndex: new () => object };
		const index = root.LineIndex.make("a\nb");
		assert.instanceOf(index, module.LineIndex);
		assert.strictEqual(index.constructor, module.LineIndex);
	});

	it("a consumer's inferred exports name the namespace", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /LineIndex\.LineIndex/);
		assert.match(fromRoot, /LineSplitter\.text/);
		assert.match(fromModule, /import\("@effected\/source\/LineIndex"\)\.LineIndex/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});
