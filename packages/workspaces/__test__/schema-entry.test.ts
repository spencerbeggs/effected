// The ./schema entry runs on workerd: a Cloudflare Worker reads a repository's publish shape and versioning through
// it. So neither its source graph nor its built graph may reach a `node:` module, another kit package, or this
// package's filesystem-backed modules. The source graph is walked without type-only statements, which the compiler
// erases: the entry re-exports `VersioningStrategy.detect`'s requirement closure as types alone. The built graph is
// read from the build the root vitest setup refreshes.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import type { ModuleGraphResult } from "@effected/testing";
import { ModuleGraph } from "@effected/testing";
import { Effect, Schema } from "effect";
import * as Root from "../src/index.js";
import { WorkspaceDiscoveryKey } from "../src/internal/discoveryKey.js";
import * as Entry from "../src/schema.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "../src");
const BUILT = resolve(HERE, "../dist/prod/npm/pkg");

const EXPORTS = [
	"PublishConfig",
	"PublishTarget",
	"ReleaseTag",
	"TagStyle",
	"TrackingTag",
	"VersioningStrategy",
	"VersioningStrategyType",
	"classifyTag",
] as const;

const pkg = (name: string) =>
	Root.WorkspacePackage.make({
		name,
		version: "1.0.0",
		path: `/repo/packages/${name}`,
		packageJsonPath: `/repo/packages/${name}/package.json`,
		relativePath: `packages/${name}`,
		workspaceRoot: "/repo",
	});

const nodeImports = (graph: ModuleGraphResult): ReadonlyArray<string> =>
	[...graph.imports].flatMap(([file, specifiers]) =>
		specifiers.filter((specifier) => specifier.startsWith("node:")).map((specifier) => `${file}: ${specifier}`),
	);

describe("the ./schema entry", () => {
	it("exports the schema surface, each the root's own object rather than a copy", () => {
		const entry: Record<string, unknown> = { ...Entry };
		const root: Record<string, unknown> = { ...Root };
		assert.deepStrictEqual(Object.keys(entry).sort(), [...EXPORTS].sort());
		for (const name of EXPORTS) assert.strictEqual(entry[name], root[name], name);
	});

	it("a value decoded through the entry is an instance of the root's class", () => {
		const config = Schema.decodeUnknownSync(Entry.PublishConfig)({ access: "public" });
		assert.instanceOf(config, Root.PublishConfig);
		const strategy = Entry.VersioningStrategy.classify({ packages: ["@acme/a", "@acme/b"] });
		assert.instanceOf(strategy, Root.VersioningStrategy);
		assert.deepStrictEqual(
			strategy.tagsFor([{ name: "@acme/a", version: "1.2.3" }]).map((tag) => tag.value),
			["@acme/a@1.2.3"],
		);
	});

	it("its source graph reaches effect only, and no filesystem-backed module of the package", () => {
		const graph = ModuleGraph.walk(resolve(SRC, "schema.ts"), { extension: ".ts", typeImports: false });
		assert.deepStrictEqual(
			graph.modules.map((file) => file.slice(SRC.length + 1)),
			[
				"Publishability.ts",
				"PublishConfig.ts",
				"ReleaseTag.ts",
				"VersioningStrategy.ts",
				"internal/discoveryKey.ts",
				"schema.ts",
			].sort(),
		);
		assert.deepStrictEqual(graph.packages, ["effect"]);
		assert.deepStrictEqual(nodeImports(graph), []);
	});

	it("its built graph reaches effect only", () => {
		const graph = ModuleGraph.walk(join(BUILT, "schema.js"));
		assert.isTrue(graph.modules.some((file) => file.endsWith("VersioningStrategy.js")));
		assert.isFalse(
			graph.modules.some((file) =>
				["index.js", "WorkspaceDiscovery.js", "WorkspacePackage.js", "ConfigDependencyHooks.js"].some((name) =>
					file.endsWith(`/${name}`),
				),
			),
		);
		assert.deepStrictEqual(graph.packages, ["effect"]);
		assert.deepStrictEqual(nodeImports(graph), []);
	});

	it("mutation control: a runtime edge into a node-reaching module is found, a type-only one is not", () => {
		const read = ModuleGraph.files({
			"/p/schema.js": 'export type { D } from "./WorkspaceDiscovery.js";\nexport * from "./VersioningStrategy.js";',
			"/p/VersioningStrategy.js": 'import { x } from "./ConfigDependencyHooks.js";\nexport const y = x;',
			"/p/ConfigDependencyHooks.js": 'import { pathToFileURL } from "node:url";\nexport const x = pathToFileURL;',
			"/p/WorkspaceDiscovery.js": 'import { readFileSync } from "node:fs";\nexport const d = readFileSync;',
		});
		const graph = ModuleGraph.walk("/p/schema.js", { read, typeImports: false });
		assert.deepStrictEqual(nodeImports(graph), ["/p/ConfigDependencyHooks.js: node:url"]);
		assert.isFalse(graph.modules.includes("/p/WorkspaceDiscovery.js"));
	});

	it.effect("VersioningStrategy.detect reaches WorkspaceDiscovery through its key, which names the same slot", () =>
		Effect.gen(function* () {
			assert.strictEqual(WorkspaceDiscoveryKey.key, Root.WorkspaceDiscovery.key);
			// Two publishable packages classify as independent only if detect read the provided discovery service.
			const strategy = yield* Entry.VersioningStrategy.detect();
			assert.strictEqual(strategy.type, "independent");
			assert.deepStrictEqual(strategy.publishablePackages, ["a", "b"]);
		}).pipe(
			Effect.provide(Root.PublishabilityDetector.layerNpm),
			Effect.provide(Root.WorkspaceDiscovery.layerTest({ listPackages: () => Effect.succeed([pkg("a"), pkg("b")]) })),
		),
	);

	it("is exported by the published manifest", () => {
		const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
			readonly exports?: Record<string, unknown>;
		};
		assert.deepStrictEqual(manifest.exports?.["./schema"], {
			types: "./schema.d.ts",
			import: "./schema.js",
			default: "./schema.js",
		});
	});
});
