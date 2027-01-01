// @module-tag int
// The built package as a consumer gets it: its export map, the test tooling that only its own entry reaches, one
// instance of each class across its entries, a session driven by a plain Node program, and the declarations a
// consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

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
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"LspEdit",
	"LspFrame",
	"LspMessage",
	"LspPositionIndex",
	"LspStdio",
	"LspTrace",
	"LspUri",
	"LspWatchedFiles",
];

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

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("lsp"), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** Every built `.js` file that `start` loads, itself included, and the bare specifiers each one names, comments aside. */
const loadedFrom = (
	start: string,
): { readonly files: ReadonlyArray<string>; readonly specifiers: ReadonlyArray<string> } => {
	const directory = built("lsp");
	const seen = new Set<string>();
	const found: Array<string> = [];
	const pending = [join(directory, start)];
	while (pending.length > 0) {
		const file = pending.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		for (const [, specifier] of code.matchAll(/\b(?:from|import)\s*\(?\s*["'`]([^"'`]+)["'`]/g)) {
			if (specifier === undefined) continue;
			if (specifier.startsWith(".")) pending.push(join(dirname(file), specifier));
			else found.push(`${relative(directory, file)}: ${specifier}`);
		}
	}
	return { files: [...seen].map((file) => relative(directory, file)).sort(), specifiers: found.sort() };
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("lsp"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-lsp-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: copies of the built package and of
 * telemetry, its one kit dependency, and a link to `effect`, its only peer.
 */
const consumer = (name: string): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	for (const dependency of ["lsp", "telemetry"]) {
		cpSync(built(dependency), join(modules, "@effected", dependency), { recursive: true });
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and the special entry, and closes internal", () => {
		assert.deepStrictEqual(
			Object.keys(exportsOfBuild()).sort(),
			[".", ...MODULES.map((module) => `./${module}`), "./internal/*", "./package.json", "./testing"].sort(),
		);
		assert.strictEqual(exportsOfBuild()["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("lsp"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("lsp"), copy, { recursive: true });
		rmSync(join(copy, "LspFrame.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./LspFrame: ./LspFrame.d.ts"]);
	});

	it("only the testing entry loads the test tooling, and no entry names a module of Node's", () => {
		const main = loadedFrom("index.js");
		assert.include(main.files, "LspFrame.js");
		const isTooling = (file: string) => file.startsWith("testing") || file.endsWith("lspTestError.js");
		assert.deepStrictEqual(main.files.filter(isTooling), []);
		const testing = loadedFrom("testing.js");
		assert.include(testing.files, "testing/LspProcess.js");
		assert.include(testing.files.filter(isTooling), "internal/lspTestError.js");
		for (const { specifiers } of [main, testing]) {
			assert.isAbove(specifiers.length, 0);
			assert.deepStrictEqual(
				specifiers.filter((found) => found.includes(": node:")),
				[],
			);
		}
	});

	// `instanceof` fails on a second copy of a class, so the error a module raises has to be the one the root exports.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			// The one module of types alone has no runtime member.
			assert.strictEqual(members.length > 0, name !== "LspMessage", name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
	});
});

describe("a consumer of the built package", () => {
	it("frames, decodes and drives a server through every entry", { timeout: 30_000 }, () => {
		const program = spawnSync(process.execPath, ["exchange.js"], { cwd: consumer("program"), encoding: "utf8" });
		assert.strictEqual(program.status, 0, program.stderr);
		assert.deepStrictEqual(JSON.parse(program.stdout), {
			uri: "file:///a%20%C3%A9.ts",
			malformed: "MissingContentLength",
			ended: "StreamEnded",
		});
	});

	it("infers and annotates exports that name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer("types");
		const compiled = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(compiled.status, 0, `${compiled.stdout}${compiled.stderr}`);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const fromRoot = output("fromRoot");
		const fromModule = output("fromModule");
		const fromTesting = output("fromTesting");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /<LspFrame\.Decoded, LspFrame\.LspFrameError>/);
		assert.match(fromRoot, /Option<LspEdit\.TextEdit>/);
		assert.match(fromRoot, /index: LspPositionIndex\.LspPositionIndex/);
		assert.match(fromRoot, /<LspWatchedFiles\.Registration, LspWatchedFiles\.LspWatchedFilesUnsupportedError>/);
		assert.match(fromModule, /import\("@effected\/lsp\/LspFrame"\)\.LspFrameError/);
		assert.match(fromModule, /import\("@effected\/lsp\/LspPositionIndex"\)\.LspPositionIndex/);
		assert.match(fromTesting, /Effect<LspProbe\.Result, LspTestError\.LspTestError \| /);
		assert.match(fromTesting, /Effect<LspMessage\.LspMessage, LspTestError\.LspTestError>/);
		assert.match(fromTesting, /Effect<LspProcess\.LspProcess, /);
		for (const emitted of [fromRoot, fromModule, fromTesting]) assert.notInclude(emitted, "internal");
	});

	// Why the fixture annotates: an inferred type cannot name the error without the import, and the import alone is unused.
	it("cannot export an inferred error of the test tooling", { timeout: 60_000 }, () => {
		const directory = consumer("inferred");
		const source = (imports: string) =>
			[
				`import { LspProbe, type LspProcess${imports} } from "@effected/lsp/testing";`,
				'import { ChildProcess } from "effect/process";',
				'export const probed = LspProbe.initialize(ChildProcess.make("server"));',
				"export const greet = (server: LspProcess.LspProcess) => server.handshake();",
			].join("\n");
		writeFileSync(join(directory, "src", "noImport.ts"), source(""));
		writeFileSync(join(directory, "src", "bareImport.ts"), source(", type LspTestError"));
		const { stdout } = spawnSync(TSC, ["--project", join(directory, "tsconfig.json"), "--pretty", "false"], {
			cwd: directory,
			encoding: "utf8",
		});
		const found = [...stdout.matchAll(/^src\/(\w+)\.ts\((\d+),\d+\): error (TS\d+)/gm)].map(
			([, file, line, code]) => `${file}:${line} ${code}`,
		);
		assert.deepStrictEqual(found.sort(), ["bareImport:1 TS6133", "noImport:3 TS2883", "noImport:4 TS2883"]);
	});
});
