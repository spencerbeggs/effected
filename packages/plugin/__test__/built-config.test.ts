// A `schemastore.config.ts` compiles against the built declarations, as a consumer's does. `re-exports.test.ts` types
// the same call sites against `src/`, which says nothing of what the declaration bundle made of them.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PLUGIN = resolve(import.meta.dirname, "..");
const TSC = join(PLUGIN, "node_modules/.bin/tsc");

const consumer = realpathSync(mkdtempSync(join(tmpdir(), "effected-plugin-config-")));
afterAll(() => rmSync(consumer, { recursive: true, force: true }));

mkdirSync(join(consumer, "node_modules/@effected"), { recursive: true });
symlinkSync(join(PLUGIN, "dist/prod/npm/pkg"), join(consumer, "node_modules/@effected/plugin"));
symlinkSync(join(PLUGIN, "node_modules/effect"), join(consumer, "node_modules/effect"));
writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", type: "module" }));
writeFileSync(
	join(consumer, "tsconfig.json"),
	JSON.stringify({
		compilerOptions: {
			module: "nodenext",
			target: "esnext",
			lib: ["esnext", "dom"],
			strict: true,
			exactOptionalPropertyTypes: true,
			skipLibCheck: false,
			noEmit: true,
			types: [],
		},
		files: ["schemastore.config.ts"],
	}),
);

const CONFIG = `
import type { GitHubHostedSchemaInput, SchemaEntryInput, SchemastoreConfig } from "@effected/plugin";
import {
	CatalogEntry,
	DriftPolicy,
	HostedSchema,
	KeywordFamilies,
	SchemaTarget,
	SchemaVersion,
	SchemaVersioning,
	SchemastoreVersion,
	defineSchemastore,
} from "@effected/plugin";
import type { Option } from "effect";
import { Schema } from "effect";

const Output = Schema.Struct({ name: Schema.String });
const where: GitHubHostedSchemaInput = { repo: "my-org/my-tool", path: "schemas", name: "output", versions: ["1.0"] };

export const output: HostedSchema = HostedSchema.github(where);
export const own: HostedSchema = new HostedSchema({ name: "own", baseUrl: "https://example.com/schemas" });
export const isHosted = (value: unknown): value is HostedSchema => value instanceof HostedSchema;
export const hosts: ReadonlyArray<HostedSchema> = [
	HostedSchema.schemastore({ name: "config" }),
	HostedSchema.custom({ name: "config", baseUrl: new URL("https://example.com/schemas") }),
];

export const entry: CatalogEntry = CatalogEntry.assemble({
	name: "config",
	description: "My tool's configuration.",
	fileMatch: ["my-tool.json"],
	baseUrl: "https://example.com/schemas",
	versions: [SchemaVersion.make("1.0")],
});
export const checks: ReadonlyArray<string> = CatalogEntry.lintFileMatch(["config.json"]).map(({ check }) => check);

export const unversioned: SchemaTarget = SchemaTarget.make({ schema: Output, $id: "https://e.com/o.json", path: "o.json" });
export const targets: ReadonlyArray<SchemaTarget> = [
	unversioned,
	SchemaTarget.make({ schema: Output, $id: "https://e.com/o.json", name: "o", path: "o.json", version: "1.0" }),
];
// @ts-expect-error a versioned target needs a name
SchemaTarget.make({ schema: Output, $id: "https://e.com/o.json", path: "o.json", version: "1.0" });

export interface Parts {
	readonly drift: DriftPolicy;
	readonly families: KeywordFamilies;
	readonly versioning: SchemaVersioning;
	readonly version: SchemastoreVersion;
}
export const rules = DriftPolicy.rules({ annotations: { removed: "refuse" } });
export const declared: boolean = KeywordFamilies.isDeclared("x-ai-hint");
export const fileName: string = SchemaVersioning.fileName("o", SchemaVersion.make("1.0"), "versioned", {
	appendVersion: false,
});

const entryInput: SchemaEntryInput = { schema: Output, hosted: output, drift: "strict" };
const config: SchemastoreConfig = defineSchemastore({
	name: "my-tool",
	outputDir: "schemas",
	baseUrl: "https://example.com/schemas",
	schemas: {
		output: entryInput,
		config: { schema: Output, catalog: { description: "My tool's configuration.", fileMatch: ["my-tool.json"] } },
	},
});
export const stamp: Option.Option<string> = SchemastoreVersion.of(config);
export default config;
`;

const compile = (source: string) => {
	writeFileSync(join(consumer, "schemastore.config.ts"), source);
	const { status, stdout, stderr } = spawnSync(TSC, ["-p", consumer], { encoding: "utf8" });
	return { status, output: stdout + stderr };
};

describe("a config against the built declarations", () => {
	it("compiles with library checking on", () => {
		const { status, output } = compile(CONFIG);
		assert.strictEqual(status, 0, output);
	}, 60_000);

	// Each control is the config above with one name the package does not have, so the pass above is about the names.
	it.each([
		["CatalogEntry.assemble", "CatalogEntry.assembled"],
		["HostedSchema.github(", "HostedSchema.gitHub("],
		["SchemastoreVersion.of(", "SchemastoreVersion.get("],
		["readonly drift: DriftPolicy;", "readonly drift: DriftPolicies;"],
	])(
		"fails when %s is written %s",
		(name, wrong) => {
			assert.include(CONFIG, name);
			const { status, output } = compile(CONFIG.replace(name, wrong));
			assert.notStrictEqual(status, 0);
			assert.match(output, /schemastore\.config\.ts\(\d+,\d+\): error TS(2339|2304|2551|2552)/);
		},
		60_000,
	);
});
