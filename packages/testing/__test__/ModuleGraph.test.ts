import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "../src/ModuleGraph.js";

const walk = (files: Record<string, string>, options: Parameters<typeof ModuleGraph.walk>[1] = {}) =>
	ModuleGraph.walk("/p/index.js", { ...options, read: ModuleGraph.files(files) });

describe("ModuleGraph.walk", () => {
	it("follows relative imports transitively, through a re-export and a lazy import, and collects bare specifiers", () => {
		const result = walk({
			"/p/index.js": 'export { A } from "./a.js";\nimport "effect";',
			"/p/a.js": 'export const A = () => import("./sub/b.js");',
			"/p/sub/b.js": 'import { Toml } from "@effected/toml";\nexport * from "../c.js";',
			"/p/c.js": "import * as fs from 'node:fs';\nconst os = require(\"node:os\");",
		});
		assert.deepStrictEqual(result.packages, ["@effected/toml", "effect", "node:fs", "node:os"]);
		assert.deepStrictEqual(result.modules, ["/p/a.js", "/p/c.js", "/p/index.js", "/p/sub/b.js"]);
		assert.deepStrictEqual(result.imports.get("/p/sub/b.js"), ["@effected/toml", "../c.js"]);
	});

	it("reads no specifier out of a comment, a string, a template or a regular expression", () => {
		const result = walk({
			"/p/index.js": [
				'/** @example import { Yaml } from "@effected/yaml" */',
				'// import "node:fs";',
				"const text = \"import x from 'node:os'\";",
				'const glob = "src/**/*.ts"; import "effect";',
				// A template whose `${…}` holds a string literal, built in two halves so the fixture is not a placeholder.
				`const t = \`import("node:path") $` + `{/"node:dns"/.test(t)} from "node:url"\`;`,
				'const re = /from "node:net"/u;',
				'const half = 4 / 2; import { B } from "./b.js"; const other = 1 / 2;',
			].join("\n"),
			"/p/b.js": "export const B = 1;",
		});
		assert.deepStrictEqual(result.packages, ["effect"], "the import after a glob string is still read");
		assert.include(result.modules, "/p/b.js", "the import between two divisions is still read");
	});

	it("reads a regular expression inside a template's placeholder as one, so a quote in it opens no string", () => {
		const result = walk({
			"/p/index.js": [`const t = \`$` + `{/'/.test(x)}\`; import "node:dns";`, 'import "effect";'].join("\n"),
		});
		assert.deepStrictEqual(result.packages, ["effect", "node:dns"]);
	});

	it("rewrites a relative .js specifier with extension, for a src walk", () => {
		const result = ModuleGraph.walk("/p/index.ts", {
			extension: ".ts",
			read: ModuleGraph.files({ "/p/index.ts": 'export * from "./a.js";', "/p/a.ts": 'import "effect";' }),
		});
		assert.deepStrictEqual(result.packages, ["effect"]);
	});

	it("drops dynamic imports with dynamic: false, and type-only statements with typeImports: false", () => {
		const files = {
			"/p/index.js": [
				'import type { A } from "node:fs";',
				'export type { B } from "node:os";',
				'import { type C } from "node:path";',
				'import type, { D } from "node:url";',
				'const lazy = () => import("node:net");',
			].join("\n"),
		};
		assert.deepStrictEqual(walk(files).packages, ["node:fs", "node:net", "node:os", "node:path", "node:url"]);
		assert.deepStrictEqual(walk(files, { dynamic: false, typeImports: false }).packages, ["node:path", "node:url"]);
	});

	it("keeps a require after a type-only statement with typeImports: false, since a require is never type-only", () => {
		const text =
			'export type O = {};\nconst os = require("node:os");\nimport type { P } from "node:path";\nconst fs = require("node:fs");';
		assert.deepStrictEqual(ModuleGraph.specifiers(text, { typeImports: false }), ["node:os", "node:fs"]);
	});

	it("reports a core Effect module as effect, and a grouped or nested subpath as written", () => {
		const files = {
			"/p/index.js": 'import * as Schema from "effect/Schema";\nexport * from "./a.js";',
			"/p/a.js": 'import * as Effect from "effect/Effect";\nimport { pipe } from "effect";',
		};
		assert.deepStrictEqual(walk(files).packages, ["effect"]);
		assert.deepStrictEqual(
			walk(files).imports.get("/p/index.js"),
			["effect/Schema", "./a.js"],
			"imports stay as written",
		);
		const wider = {
			...files,
			"/p/a.js":
				'import "effect/http";\nimport "effect/unstable/Http";\nimport "effect/ui/html";\nimport "effect-x/Schema";',
		};
		assert.deepStrictEqual(walk(wider).packages, [
			"effect",
			"effect-x/Schema",
			"effect/http",
			"effect/ui/html",
			"effect/unstable/Http",
		]);
	});

	it("throws for a relative import it cannot read, so a broken link never reads as clean", () => {
		assert.throws(() => walk({ "/p/index.js": 'import "./missing.js";' }), /missing\.js/);
	});

	it("ends on an import cycle", () => {
		const result = walk({ "/p/index.js": 'import "./a.js";', "/p/a.js": 'import "./index.js"; import "effect";' });
		assert.deepStrictEqual(result.packages, ["effect"]);
	});
});

describe("ModuleGraph.specifiers", () => {
	it("answers one module's specifiers in source order", () => {
		assert.deepStrictEqual(ModuleGraph.specifiers('import "b";\nexport * from "./a.js";'), ["b", "./a.js"]);
	});
});

describe("ModuleGraph.nodeImports", () => {
	it("names each node: specifier with its module, modules sorted and specifiers in source order", () => {
		const graph = walk({
			"/p/index.js": 'import "effect";\nexport * from "./z.js";\nexport * from "./a.js";',
			"/p/z.js": 'import { join } from "node:path";\nimport { readFileSync } from "node:fs";',
			"/p/a.js": 'import { spawn } from "node:child_process";\nimport "@effected/source";',
		});
		assert.deepStrictEqual(ModuleGraph.nodeImports(graph), [
			"/p/a.js: node:child_process",
			"/p/z.js: node:path",
			"/p/z.js: node:fs",
		]);
		assert.deepStrictEqual(graph.packages, [
			"@effected/source",
			"effect",
			"node:child_process",
			"node:fs",
			"node:path",
		]);
	});

	it("answers [] for a graph that reaches no built-in, and skips one only a comment or a type-only edge names", () => {
		const files = {
			"/p/index.js": '/** import "node:comment" */\nexport type { D } from "./d.js";\nimport "effect";',
			"/p/d.js": 'import { readFileSync } from "node:fs";',
		};
		assert.deepStrictEqual(ModuleGraph.nodeImports(walk(files, { typeImports: false })), []);
		// The control: with type-only edges counted, the same graph reaches node:fs.
		assert.deepStrictEqual(ModuleGraph.nodeImports(walk(files)), ["/p/d.js: node:fs"]);
	});
});
