import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module reachable from an entrypoint through relative imports, `import type` included, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

const TEST_TOOLING = /src\/(testing(\/.*)?|internal\/lspTestError)\.ts$/;

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` imports the probe or the process client", () => {
		const offenders = reachableFrom(resolve(SRC, "index.ts")).filter((file) => TEST_TOOLING.test(file));
		assert.deepStrictEqual(offenders, [], "test tooling belongs behind ./testing");
	});

	it("positive control: the walker resolves the main entry's modules", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		assert.isTrue(reachable.some((file) => /src\/LspFrame\.ts$/.test(file)));
		assert.isTrue(reachable.some((file) => /src\/LspStdio\.ts$/.test(file)));
	});

	it("positive control: ./testing DOES reach the probe, and the same pattern sees it", () => {
		const reachable = reachableFrom(resolve(SRC, "testing.ts"));
		assert.isTrue(reachable.some((file) => /src\/testing\/LspProbe\.ts$/.test(file)));
		assert.isTrue(reachable.some((file) => /src\/testing\/LspProcess\.ts$/.test(file)));
		assert.isTrue(reachable.some((file) => TEST_TOOLING.test(file)));
	});
});
