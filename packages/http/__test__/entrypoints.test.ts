import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every import specifier in a module, as written. */
const specifiersOf = (file: string): ReadonlyArray<string> => ModuleGraph.specifiers(readFileSync(file, "utf8"));

/** Every module reachable from an entrypoint through relative imports, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

describe("root entrypoint", () => {
	it("exports the public surface and nothing from src/internal", async () => {
		const main = await import("../src/index.js");
		assert.deepStrictEqual(Object.keys(main).sort(), [
			"HttpBodyDecodeError",
			"HttpBodyTooLargeError",
			"HttpMetrics",
			"HttpTracing",
			"ResponseBody",
		]);
		const reexported = specifiersOf(resolve(SRC, "index.ts"));
		assert.isTrue(reexported.length > 0);
		assert.deepStrictEqual(
			reexported.filter((specifier) => specifier.includes("internal")),
			[],
		);
	});

	it("reaches every module and no node: import, so it runs on workerd", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		// positive control: the walker resolves through to every module
		assert.isTrue(reachable.some((file) => file.endsWith("internal/telemetry.ts")));
		assert.isTrue(reachable.some((file) => file.endsWith("ResponseBody.ts")));
		assert.isTrue(reachable.some((file) => file.endsWith("HttpBodyTooLargeError.ts")));
		assert.isTrue(reachable.some((file) => file.endsWith("HttpBodyDecodeError.ts")));
		assert.isTrue(reachable.some((file) => file.endsWith("HttpMetrics.ts")));
		assert.isTrue(reachable.some((file) => file.endsWith("HttpTracing.ts")));
		const nodeImports = reachable.flatMap((file) =>
			specifiersOf(file)
				.filter((specifier) => specifier.startsWith("node:"))
				.map((specifier) => `${file}: ${specifier}`),
		);
		assert.deepStrictEqual(nodeImports, []);
	});

	it("the walker sees a node: import in every import form", () => {
		assert.include(specifiersOf(fileURLToPath(import.meta.url)), "node:fs");
		const fixture = [
			'import "node:side-effect";',
			"import 'node:single-quoted';",
			'const lazy = await import("node:dynamic");',
			'export { thing } from "node:reexport";',
			'import type { T } from "node:type-only";',
		].join("\n");
		assert.deepStrictEqual([...ModuleGraph.specifiers(fixture)].sort(), [
			"node:dynamic",
			"node:reexport",
			"node:side-effect",
			"node:single-quoted",
			"node:type-only",
		]);
	});
});
