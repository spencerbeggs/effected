import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import { kitSourceFiles, rewriteEffectImports, rootImportLines } from "../lib/scripts/effect-subpath-imports.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const SUBPATHS = new Set(["Array", "Effect", "Function", "Layer", "Schema"]);

describe("the Effect import codemod", () => {
	it("rewrites a value import to one namespace import per module", () => {
		assert.strictEqual(
			rewriteEffectImports('import { Effect, Schema } from "effect";\n', SUBPATHS),
			'import * as Effect from "effect/Effect";\nimport * as Schema from "effect/Schema";\n',
		);
	});

	it("keeps an alias as the local name", () => {
		assert.strictEqual(
			rewriteEffectImports('import { Array as Arr, Function as Fn } from "effect";\n', SUBPATHS),
			'import * as Arr from "effect/Array";\nimport * as Fn from "effect/Function";\n',
		);
	});

	it("splits a mixed import into type and value lines", () => {
		assert.strictEqual(
			rewriteEffectImports('import { type Effect, Schema } from "effect";\n', SUBPATHS),
			'import type * as Effect from "effect/Effect";\nimport * as Schema from "effect/Schema";\n',
		);
	});

	it("rewrites a type-only import", () => {
		assert.strictEqual(
			rewriteEffectImports('import type { Layer } from "effect";\n', SUBPATHS),
			'import type * as Layer from "effect/Layer";\n',
		);
	});

	it("leaves a name with no subpath on the root import", () => {
		assert.strictEqual(
			rewriteEffectImports('import { Effect, pipe } from "effect";\n', SUBPATHS),
			'import * as Effect from "effect/Effect";\nimport { pipe } from "effect";\n',
		);
	});

	it("leaves an import inside a comment alone", () => {
		const source = ' * import { Effect } from "effect";\n';
		assert.strictEqual(rewriteEffectImports(source, SUBPATHS), source);
	});

	it("rewrites a multi-line import as one statement", () => {
		assert.strictEqual(
			rewriteEffectImports('import {\n\tEffect,\n\ttype Layer,\n} from "effect";\nconst a = 1;\n', SUBPATHS),
			'import * as Effect from "effect/Effect";\nimport type * as Layer from "effect/Layer";\nconst a = 1;\n',
		);
	});

	it("leaves an import inside a comment or a string alone", () => {
		for (const source of [
			'// import { Effect } from "effect";\n',
			"const a = 'import { Effect } from \"effect\";';\n",
			'const a = `import { Effect } from "effect";`;\n',
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text that holds a template
			'const a = `${b}\nimport { Effect } from "effect";\n`;\n',
		]) {
			assert.strictEqual(rewriteEffectImports(source, SUBPATHS), source);
			assert.deepStrictEqual(rootImportLines(source), []);
		}
	});

	it("leaves a statement holding a comment alone rather than dropping the comment", () => {
		const source = 'import { Effect /* why */ } from "effect";\n';
		assert.strictEqual(rewriteEffectImports(source, SUBPATHS), source);
	});

	it("leaves other packages and Effect subpaths alone", () => {
		const source =
			'import { A } from "./a.js";\nimport { HttpClient } from "effect/http";\nexport { B } from "./b.js";\n';
		assert.strictEqual(rewriteEffectImports(source, SUBPATHS), source);
		assert.deepStrictEqual(rootImportLines(source), []);
	});
});

describe("Effect modules are imported by subpath", () => {
	it("reports the line of a root import that names a module", () => {
		assert.deepStrictEqual(rootImportLines('const a = 1;\nimport { Schema } from "effect";\n'), [2]);
	});

	it("reports every spelling that reaches the whole root (positive control)", () => {
		assert.deepStrictEqual(rootImportLines('import type { Layer } from "effect";\n'), [1]);
		assert.deepStrictEqual(rootImportLines("import { type Layer, pipe } from 'effect';\n"), [1]);
		assert.deepStrictEqual(rootImportLines('import {\n\tpipe,\n\tSchema as S,\n} from "effect";\n'), [1]);
		assert.deepStrictEqual(rootImportLines('import * as E from "effect";\n'), [1]);
		assert.deepStrictEqual(rootImportLines('export { Schema } from "effect";\n'), [1]);
		assert.deepStrictEqual(rootImportLines('const a = 1;\nimport "effect";\n'), [2]);
	});

	it("leaves a side-effect import of the root unrewritten, and accepts one of a subpath", () => {
		assert.strictEqual(rewriteEffectImports('import "effect";\n', SUBPATHS), 'import "effect";\n');
		assert.deepStrictEqual(rootImportLines('import "effect/Schema";\nimport("effect");\n'), []);
	});

	it("accepts a root import of functions only", () => {
		assert.deepStrictEqual(rootImportLines('import { flow, pipe } from "effect";\n'), []);
	});

	it("finds no root import of a module in the kit's source; `pnpm imports:effect` rewrites one", () => {
		const files = kitSourceFiles(ROOT);
		const packages = new Set(files.map((file) => file.split("/")[1]));
		assert.isAtLeast(packages.size, 58, "the scan must reach every package");
		const offences = files.flatMap((file) =>
			rootImportLines(readFileSync(join(ROOT, file), "utf8")).map((line) => `${file}:${line}`),
		);
		assert.deepStrictEqual(offences, []);
	});
});
