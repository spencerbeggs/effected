// @module-tag int
// The built package as a consumer gets it: what each subpath answers, and what a consumer of the document alone loads.
// The root globalSetup rebuilds `dist/prod` before every run.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Schema from "effect/Schema";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");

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

/** The JavaScript file an `exports` key names. */
const fileOf = (key: string): string => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return join(built("schema-org"), target.import);
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> =>
	(await import(/* @vite-ignore */ pathToFileURL(fileOf(key)).href)) as Record<string, unknown>;

/** A graph and the issues the package reported on it before its conformance modules had subpaths. */
const stored = json<{ readonly graph: unknown; readonly issues: ReadonlyArray<unknown> }>(
	join(PACKAGE, "__test__", "fixtures", "encoded-classes.json"),
);

/** Every built file a consumer of `key` loads, relative to the build. */
const loaded = (key: string): ReadonlyArray<string> =>
	ModuleGraph.walk(fileOf(key)).modules.map((file) => relative(built("schema-org"), file));

describe("the conformance modules, by subpath", () => {
	it("./Conformance and ./Vocabulary judge one graph as the validate entry did", async () => {
		const { JsonLdDocument } = (await entry(
			"./JsonLdDocument",
		)) as unknown as typeof import("../../src/JsonLdDocument.js");
		const { Conformance } = (await entry("./Conformance")) as unknown as typeof import("../../src/Conformance.js");
		const { Vocabulary } = (await entry("./Vocabulary")) as unknown as typeof import("../../src/Vocabulary.js");
		const graph = Schema.decodeUnknownSync(Schema.toCodecJson(JsonLdDocument))(stored.graph);
		assert.isAbove(stored.issues.length, 4);
		assert.deepStrictEqual(
			Conformance.check(graph).map((issue) => ({ ...issue })),
			stored.issues,
		);
		assert.strictEqual(Vocabulary.version, "30.0");
		assert.isFalse(Vocabulary.isPropertyOn("softwareVersion", "SoftwareSourceCode"));
	});

	it("the root exports them too, and there is no ./validate entry", async () => {
		const root = await entry(".");
		assert.strictEqual(root.Conformance, (await entry("./Conformance")).Conformance);
		assert.strictEqual(root.Vocabulary, (await entry("./Vocabulary")).Vocabulary);
		assert.notProperty(exportsOfBuild(), "./validate");
		assert.isFalse(existsSync(join(built("schema-org"), "validate.js")));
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
