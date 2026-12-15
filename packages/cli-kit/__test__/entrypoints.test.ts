import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module reachable from an entrypoint through relative imports, `import type` included, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` imports CliTest", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		const offenders = reachable.filter((file) => /src\/(CliTest|testing|TestTerminal)\.ts$/.test(file));
		assert.deepStrictEqual(offenders, [], "test utilities belong behind ./testing");
	});

	it("positive control: ./testing DOES reach CliTest", () => {
		const reachable = reachableFrom(resolve(SRC, "testing.ts"));
		assert.isAbove(reachable.length, 1, "the walker must actually resolve imports");
		assert.isTrue(reachable.some((file) => /src\/CliTest\.ts$/.test(file)));
	});

	it("the walker resolves the main entry's modules, or it proves nothing", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		assert.isTrue(reachable.some((file) => /src\/CliRuntime\.ts$/.test(file)));
	});

	it("the main entry exports the whole presentation layer, and only testing exports the test doubles", async () => {
		const main = await import("../src/index.js");
		const testing = await import("../src/testing.js");
		assert.deepStrictEqual(Object.keys(main).sort(), [
			"Cancelled",
			"CliAudience",
			"CliColor",
			"CliDoc",
			"CliEnv",
			"CliExit",
			"CliFailure",
			"CliFormat",
			"CliInteractive",
			"CliLinks",
			"CliLog",
			"CliLogger",
			"CliMessage",
			"CliPath",
			"CliPrompt",
			"CliRuntime",
			"CliTheme",
			"ConfigIssueRenderer",
			"Doc",
			"Fmt",
			"GithubAnnotation",
			"Glyphs",
			"NotInteractive",
			"Render",
			"SchemaIssueRenderer",
			"Status",
			"Token",
		]);
		assert.deepStrictEqual(Object.keys(testing).sort(), ["CliTest", "CliTestFailure", "TestTerminal"]);
	});
});
