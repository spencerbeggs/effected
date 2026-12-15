import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = resolve(ROOT, "src");
const BUILT = resolve(ROOT, "dist", "prod", "npm", "pkg");

/**
 * Every module reachable from an entrypoint through static runtime imports, with the bare packages it loads: `import
 * type` and `export type` are erased at build time and skipped, and a dynamic `import()` is not a static import.
 */
const runtimeGraphOf = (entry: string, extension: ".ts" | ".js") =>
	ModuleGraph.walk(entry, { dynamic: false, typeImports: false, ...(extension === ".ts" ? { extension } : {}) });

const relative = (root: string, modules: ReadonlyArray<string>) =>
	modules.map((file) => file.slice(root.length + 1)).sort();

describe("./guard loads nothing before its guards listen", () => {
	it("./guard statically reaches only ProcessGuard, and no package at all", () => {
		const { modules, packages } = runtimeGraphOf(resolve(SRC, "guard.ts"), ".ts");
		assert.deepStrictEqual(relative(SRC, modules), ["ProcessGuard.ts", "guard.ts"]);
		assert.deepStrictEqual(packages, []);
	});

	it("the built ./guard reaches only ProcessGuard.js, and no package at all", () => {
		const entry = resolve(BUILT, "guard.js");
		assert.isTrue(existsSync(entry), "the build must have emitted dist/prod/npm/pkg/guard.js");
		const { modules, packages } = runtimeGraphOf(entry, ".js");
		assert.deepStrictEqual(relative(BUILT, modules), ["ProcessGuard.js", "guard.js"]);
		assert.deepStrictEqual(packages, []);
	});

	it("positive control: the walker sees the main entry's runtime import of effect", () => {
		const { modules, packages } = runtimeGraphOf(resolve(SRC, "index.ts"), ".ts");
		assert.isTrue(modules.some((file) => file.endsWith("Distribution.ts")));
		assert.include(packages, "effect");
	});

	it("the main entry never reaches the guard (it stays a subpath of its own)", () => {
		const { modules } = runtimeGraphOf(resolve(SRC, "index.ts"), ".ts");
		assert.isFalse(modules.some((file) => file.endsWith("ProcessGuard.ts")));
	});
});

describe("./node stays off the platform-free entries", () => {
	it("neither the main entry nor ./guard reaches StdoutDivert or a node: module", () => {
		for (const entry of ["index.ts", "guard.ts"]) {
			const { modules, packages } = runtimeGraphOf(resolve(SRC, entry), ".ts");
			assert.isFalse(
				modules.some((file) => file.endsWith("StdoutDivert.ts")),
				entry,
			);
			assert.isFalse(
				packages.some((name) => name.startsWith("node:")),
				entry,
			);
		}
	});

	it("./node reaches StdoutDivert, and only effect and node:buffer outside the package", () => {
		const { modules, packages } = runtimeGraphOf(resolve(SRC, "node.ts"), ".ts");
		assert.deepStrictEqual(relative(SRC, modules), ["StdoutDivert.ts", "node.ts"]);
		assert.deepStrictEqual(packages, ["effect", "node:buffer"]);
	});

	it("the built ./node reaches StdoutDivert.js, and only effect and node:buffer outside the package", () => {
		const entry = resolve(BUILT, "node.js");
		assert.isTrue(existsSync(entry), "the build must have emitted dist/prod/npm/pkg/node.js");
		const { modules, packages } = runtimeGraphOf(entry, ".js");
		assert.deepStrictEqual(relative(BUILT, modules), ["StdoutDivert.js", "node.js"]);
		assert.deepStrictEqual(packages, ["effect", "node:buffer"]);
	});
});
