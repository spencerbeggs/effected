// The ./commit entry runs on workerd: a Cloudflare Worker validates a pull request's squash commit in-process. So
// neither its source graph nor its built graph may reach a `node:` module, the package root, or any package beyond
// `effect` and `@effected/source` (itself checked for `node:` imports here). The built graph is read from the build
// the root vitest setup refreshes.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import type { ModuleGraphResult } from "@effected/testing";
import { ModuleGraph } from "@effected/testing";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "../src");
const BUILT = resolve(HERE, "../dist/prod/npm/pkg");
const SOURCE_SRC = resolve(HERE, "../../source/src");

const nodeImports = (graph: ModuleGraphResult): ReadonlyArray<string> =>
	[...graph.imports].flatMap(([file, specifiers]) =>
		specifiers.filter((specifier) => specifier.startsWith("node:")).map((specifier) => `${file}: ${specifier}`),
	);

describe("the ./commit entry", () => {
	it("exports the commit surface", async () => {
		const entry = await import("../src/commit.js");
		assert.deepStrictEqual(Object.keys(entry).sort(), [
			"CommitBody",
			"CommitFinding",
			"CommitFooter",
			"CommitHeader",
			"CommitLine",
			"CommitMessage",
			"CommitReport",
			"CommitRules",
			"CommitSeverity",
		]);
	});

	it("its source graph reaches effect and @effected/source only, and no module of the root", () => {
		const graph = ModuleGraph.walk(resolve(SRC, "commit.ts"), { extension: ".ts" });
		assert.deepStrictEqual(
			graph.modules.map((file) => file.slice(SRC.length + 1)),
			["CommitMessage.ts", "CommitRules.ts", "commit.ts"].sort(),
		);
		assert.deepStrictEqual(graph.packages, ["@effected/source", "effect"]);
		assert.deepStrictEqual(nodeImports(graph), []);
	});

	it("its built graph reaches effect and @effected/source only", () => {
		const graph = ModuleGraph.walk(join(BUILT, "commit.js"));
		assert.isTrue(graph.modules.some((file) => file.endsWith("CommitRules.js")));
		assert.isFalse(graph.modules.some((file) => file.endsWith("index.js") || file.endsWith("Git.js")));
		assert.deepStrictEqual(graph.packages, ["@effected/source", "effect"]);
		assert.deepStrictEqual(nodeImports(graph), []);
	});

	it("@effected/source, the one kit package it reaches, imports no node: module", () => {
		const graph = ModuleGraph.walk(join(SOURCE_SRC, "index.ts"), { extension: ".ts" });
		assert.isTrue(graph.modules.some((file) => file.endsWith("EditDistance.ts")));
		assert.deepStrictEqual(graph.packages, []);
		assert.deepStrictEqual(nodeImports(graph), []);
	});

	it("mutation control: a node: import or a root module reached through a relative import is found", () => {
		const read = ModuleGraph.files({
			"/p/commit.js": '/** import "node:comment" */\nexport * from "./CommitRules.js";',
			"/p/CommitRules.js": 'import { x } from "./Git.js";\nexport const y = x;',
			"/p/Git.js": 'import { spawn } from "node:child_process";\nexport const x = spawn;',
		});
		const graph = ModuleGraph.walk("/p/commit.js", { read });
		assert.deepStrictEqual(nodeImports(graph), ["/p/Git.js: node:child_process"]);
		assert.isTrue(graph.modules.includes("/p/Git.js"));
	});

	it("is exported by the published manifest", () => {
		const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
			readonly exports?: Record<string, unknown>;
			readonly dependencies?: Record<string, string>;
		};
		assert.deepStrictEqual(manifest.exports?.["./commit"], {
			types: "./commit.d.ts",
			import: "./commit.js",
			default: "./commit.js",
		});
		assert.isString(manifest.dependencies?.["@effected/source"]);
	});
});
