// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each class and function across its
// entries, and the declarations a consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"Yaml",
	"YamlDiagnostic",
	"YamlDocument",
	"YamlEdit",
	"YamlFormat",
	"YamlLint",
	"YamlNode",
	"YamlToken",
	"YamlVisitor",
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

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("yaml"), "package.json")).exports;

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
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("yaml"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-yaml-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * links to `effect`, its only peer, and to the builds of source and telemetry, its two dependencies.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built("yaml"), join(modules, "@effected", "yaml"), { recursive: true });
	for (const name of ["source", "telemetry"]) symlinkSync(built(name), join(modules, "@effected", name), "dir");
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
		assert.deepStrictEqual(missingTargets(built("yaml"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("yaml"), copy, { recursive: true });
		rmSync(join(copy, "YamlNode.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./YamlNode: ./YamlNode.d.ts"]);
	});

	// `instanceof` and the schema a class is both fail on a second copy of it, so a node parsed through one entry must be
	// the class of the other. The nodes, the document, the edit, the token, the diagnostic, the options and the errors are declared in
	// the closed `internal/`, which is why they can go wrong here and nowhere in the source tests.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		assert.isFunction((await entry("./Yaml")).YamlParseError);
		assert.isFunction((await entry("./YamlDiagnostic")).YamlDiagnostic);
		assert.isFunction((await entry("./YamlNode")).YamlMap);
		for (const name of MODULES) {
			const module = await entry(`./${name}`);
			assert.isNotEmpty(Object.keys(module), name);
			for (const [member, value] of Object.entries(module))
				assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
	});

	it("a consumer's inferred exports name the classes through their modules", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /read: .*<unknown, Yaml\.YamlParseError, never>/);
		assert.match(fromRoot, /write: .*<string, Yaml\.YamlStringifyError, never>/);
		assert.match(
			fromRoot,
			/Ports: Schema\.Codec<readonly \{\s*readonly port: number;\s*\}\[\], string, never, never>;/,
		);
		assert.match(fromRoot, /document: .*<YamlDocument\.YamlDocument, Yaml\.YamlParseError, never>/);
		// The fixture imports no `YamlDiagnostic`, so the compiler reaches it by the subpath.
		assert.match(
			fromRoot,
			/diagnostics: .* => readonly import\("@effected\/yaml\/YamlDiagnostic"\)\.YamlDiagnostic\[\];/,
		);
		assert.match(fromRoot, /edit: .*<readonly YamlEdit\.YamlEdit\[\], YamlFormat\.YamlModificationError, never>/);
		assert.match(fromRoot, /options: .* => YamlFormat\.FormatOptions;/);
		assert.match(fromRoot, /lint: .* => readonly YamlLint\.Diagnostic\[\];/);
		assert.match(fromRoot, /infer: .*<YamlLint\.Config, YamlLint\.YamlStyleConflictError>/);
		// The compiler writes the `YamlVisitor.Event` union out member by member.
		const events = /events: \(text: string\) => .*Stream<(\{[\s\S]*?\}), never, never>;/.exec(fromRoot)?.[1] ?? "";
		assert.deepStrictEqual([...events.matchAll(/readonly _tag: "(\w+)";/g)].map((match) => match[1]).sort(), [
			"Alias",
			"Comment",
			"Directive",
			"DocumentEnd",
			"DocumentStart",
			"Error",
			"MapEnd",
			"MapStart",
			"Pair",
			"Scalar",
			"SeqEnd",
			"SeqStart",
		]);
		assert.match(events, /readonly style: YamlNode\.ScalarStyle;/);
		assert.match(fromRoot, /key: typeof YamlNode\.YamlScalar;/);
		assert.match(fromRoot, /edit: typeof YamlEdit\.YamlEdit;/);
		assert.match(fromModule, /import\("@effected\/yaml\/Yaml"\)\.YamlParseError>/);
		assert.match(fromModule, /import\("@effected\/yaml\/YamlDocument"\)\.YamlDocument,/);
		assert.match(fromModule, /import\("@effected\/yaml\/YamlEdit"\)\.YamlEdit\[\]/);
		assert.match(fromModule, /import\("@effected\/yaml\/YamlFormat"\)\.YamlModificationError/);
		assert.match(fromModule, /import\("@effected\/yaml\/YamlLint"\)\.FixReport,/);
		assert.match(fromModule, /import\("@effected\/yaml\/YamlToken"\)\.YamlToken\[\]/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});
