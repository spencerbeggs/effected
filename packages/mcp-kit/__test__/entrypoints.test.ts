import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module reachable from an entrypoint through relative imports, `import type` included, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

/**
 * Every module reachable from an entrypoint through static runtime imports, with the bare packages it loads: `import
 * type` and `export type` are erased at build time and skipped, and a dynamic `import()` is not a static import. A
 * source entry reads `./x.js` as `./x.ts`; a built one reads the `.js` itself.
 */
const runtimeGraphOf = (entry: string) =>
	ModuleGraph.walk(entry, {
		dynamic: false,
		typeImports: false,
		...(entry.endsWith(".ts") ? { extension: ".ts" } : {}),
	});

describe("./guard loads nothing before its guards listen", () => {
	it("./guard statically reaches only McpGuard, and no package but the engine's own import-free guard", () => {
		const { modules, packages } = runtimeGraphOf(resolve(SRC, "guard.ts"));
		assert.deepStrictEqual(modules.map((file) => file.slice(SRC.length + 1)).sort(), ["McpGuard.ts", "guard.ts"]);
		assert.deepStrictEqual(packages, ["@effected/kit/guard"]);
	});

	it("the installed @effected/kit/guard itself loads no package at all", () => {
		const entry = fileURLToPath(import.meta.resolve("@effected/kit/guard"));
		const { modules, packages } = runtimeGraphOf(entry);
		assert.isAtLeast(modules.length, 2, "the walker must reach ProcessGuard behind the entry");
		assert.deepStrictEqual(packages, []);
	});

	it("the server half is behind a dynamic import", () => {
		assert.include(readFileSync(resolve(SRC, "McpGuard.ts"), "utf8"), 'await import("./internal/guardLaunch.js")');
	});

	it("positive control: the runtime walker does see static imports", () => {
		const { modules, packages } = runtimeGraphOf(resolve(SRC, "internal/guardLaunch.ts"));
		assert.isTrue(modules.some((file) => file.endsWith("McpStdio.ts")));
		assert.include(packages, "effect");
		// ...and skips a type-only import: guardLaunch imports McpGuard for a type alone.
		assert.isFalse(modules.some((file) => file.endsWith("McpGuard.ts")));
	});
});

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` imports the test clients", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		const offenders = reachable.filter((file) =>
			/src\/(McpHarness|McpProcess|McpProbe|McpToolAudit|McpTestFailure|McpWire|testing|internal\/wire)\.ts$/.test(
				file,
			),
		);
		assert.deepStrictEqual(offenders, [], "test clients belong behind ./testing");
	});

	it("positive control: ./testing DOES reach McpHarness", () => {
		const reachable = reachableFrom(resolve(SRC, "testing.ts"));
		assert.isAbove(reachable.length, 1, "the walker must actually resolve imports");
		assert.isTrue(reachable.some((file) => /src\/McpHarness\.ts$/.test(file)));
	});

	it("nothing reachable from `.` or ./testing reaches the Node-only ./node modules", () => {
		for (const entry of ["index.ts", "testing.ts"]) {
			const offenders = reachableFrom(resolve(SRC, entry)).filter((file) => /src\/(node|StdioCapture)\.ts$/.test(file));
			assert.deepStrictEqual(offenders, [], `${entry} must not load node:async_hooks`);
		}
	});

	it("positive control: ./node DOES reach StdioCapture", () => {
		const reachable = reachableFrom(resolve(SRC, "node.ts"));
		assert.isTrue(reachable.some((file) => /src\/StdioCapture\.ts$/.test(file)));
	});

	it("the walker resolves the main entry's modules, or it proves nothing", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		assert.isTrue(reachable.some((file) => /src\/McpStdio\.ts$/.test(file)));
	});
});
