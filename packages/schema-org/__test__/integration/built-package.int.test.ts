// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each class across its entries, what a
// consumer of the document alone loads, and the declarations a consumer's own build emits from it. The root
// globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"APIReference",
	"Conformance",
	"CreativeWork",
	"JsonLdDocument",
	"NodeRef",
	"Organization",
	"Person",
	"SoftwareSourceCode",
	"TechArticle",
	"Thing",
	"Vocabulary",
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

const exportsOfBuild = (): Exports =>
	json<{ readonly exports: Exports }>(join(built("schema-org"), "package.json")).exports;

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
	return join(built("schema-org"), target.import);
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> =>
	(await import(/* @vite-ignore */ pathToFileURL(fileOf(key)).href)) as Record<string, unknown>;

/** A graph and the issues on it, stored from an earlier build: see `fixtures/README.md`. */
const stored = json<{ readonly graph: unknown; readonly issues: ReadonlyArray<unknown> }>(
	join(PACKAGE, "__test__", "fixtures", "encoded-classes.json"),
);

/** Every built file a consumer of `key` loads, relative to the build. */
const loaded = (key: string): ReadonlyArray<string> =>
	ModuleGraph.walk(fileOf(key)).modules.map((file) => relative(built("schema-org"), file));

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-schema-org-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * links to `effect`, its only peer, and to the build of telemetry, its only dependency.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built("schema-org"), join(modules, "@effected", "schema-org"), { recursive: true });
	symlinkSync(built("telemetry"), join(modules, "@effected", "telemetry"), "dir");
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module, closes internal and has no ./validate entry", () => {
		const exports = exportsOfBuild();
		for (const module of MODULES) assert.property(exports, `./${module}`);
		assert.notProperty(exports, "./*");
		assert.strictEqual(exports["./internal/*"], null);
		assert.notProperty(exports, "./validate");
		assert.isFalse(existsSync(join(built("schema-org"), "validate.js")));
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("schema-org"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("schema-org"), copy, { recursive: true });
		rmSync(join(copy, "NodeRef.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./NodeRef: ./NodeRef.d.ts"]);
	});

	// `instanceof` and a schema's validation fail on a second copy of a class, so a node of one entry has to pass the
	// document of another.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const { Person } = (await entry("./Person")) as unknown as typeof import("../../src/Person.js");
		const { buildResult } = (await entry(
			"./JsonLdDocument",
		)) as unknown as typeof import("../../src/JsonLdDocument.js");
		const index = root as unknown as typeof import("../../src/index.js");
		const document = Result.getOrThrow(buildResult([Person.make({ "@id": "#alice" })]));
		assert.instanceOf(document, index.JsonLdDocument.JsonLdDocument);
		assert.instanceOf(document["@graph"][0], index.Person.Person);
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
		assert.match(fromRoot, /article: \(author: Person\.Person\) => TechArticle\.TechArticle;/);
		assert.match(fromRoot, /Effect<NodeRef\.NodeRef, NodeRef\.InvalidNodeIdError, never>/);
		assert.match(
			fromRoot,
			/Result<JsonLdDocument\.JsonLdDocument, JsonLdDocument\.ConflictingTermError \| JsonLdDocument\.DuplicateNodeIdError \| NodeRef\.InvalidNodeIdError>/,
		);
		assert.match(fromRoot, /readonly \(Conformance\.DanglingReference \| Conformance\.DeprecatedProperty \| /);
		assert.match(fromRoot, /Effect<JsonLdDocument\.JsonLdDocument, Conformance\.NonConformantGraphError, never>/);
		// Classes of namespaces the consumer does not import are reached by their subpaths.
		assert.match(fromRoot, /import\("@effected\/schema-org\/Organization"\)\.Organization \| /);
		assert.match(fromModule, /Result<import\("@effected\/schema-org\/JsonLdDocument"\)\.JsonLdDocument, /);
		assert.match(fromModule, /import\("@effected\/schema-org\/NodeRef"\)\.InvalidNodeIdError>/);
		assert.match(fromModule, /import\("@effected\/schema-org\/Conformance"\)\.NonConformantGraphError>/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});

describe("the conformance modules, by subpath", () => {
	it("./Conformance and ./Vocabulary judge one graph as the stored issues say", async () => {
		const { JsonLdDocument } = (await entry(
			"./JsonLdDocument",
		)) as unknown as typeof import("../../src/JsonLdDocument.js");
		const Conformance = (await entry("./Conformance")) as unknown as typeof import("../../src/Conformance.js");
		const Vocabulary = (await entry("./Vocabulary")) as unknown as typeof import("../../src/Vocabulary.js");
		const graph = Schema.decodeUnknownSync(Schema.toCodecJson(JsonLdDocument))(stored.graph);
		assert.isAbove(stored.issues.length, 4);
		assert.deepStrictEqual(
			Conformance.check(graph).map((issue) => ({ ...issue })),
			stored.issues,
		);
		assert.strictEqual(Vocabulary.VERSION, "30.0");
		assert.isFalse(Vocabulary.isPropertyOn("softwareVersion", "SoftwareSourceCode"));
	});
});

describe("a consumer of the document alone", () => {
	it("loads no vocabulary table, where a consumer of the conformance module does", () => {
		const TABLE = join("internal", "vocabulary.js");
		assert.include(loaded("./JsonLdDocument"), "JsonLdDocument.js");
		assert.notInclude(loaded("./JsonLdDocument"), TABLE);
		assert.include(loaded("./Conformance"), TABLE);
	});
});
