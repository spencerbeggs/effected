import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");
const { modules, packages } = ModuleGraph.walk(resolve(SRC, "index.ts"), { extension: ".ts" });

describe("root entrypoint", () => {
	it("exports the public surface", async () => {
		assert.deepStrictEqual(Object.keys(await import("../src/index.js")).sort(), [
			"catchCauseAlways",
			"causeMessage",
			"errorTypeOf",
			"mapCauseValues",
			"observeExit",
			"observeExitStatus",
			"observeSpawn",
			"sealSpan",
			"unveil",
			"unveiled",
			"veil",
		]);
	});

	it("reaches effect alone and no node: import, so it runs on workerd", () => {
		assert.lengthOf(modules, 7, "control: the walk reached every module");
		assert.deepStrictEqual(
			[...packages].filter((name) => name !== "effect" && name !== "effect/process"),
			[],
		);
	});

	it("reads no process global", () => {
		for (const file of modules) {
			const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
			assert.notMatch(code, /\bprocess\s*[.[]|globalThis/, file);
		}
	});

	it("keeps each concern in a module of its own, so one import carries no other", () => {
		for (const file of modules.filter((path) => !path.endsWith("index.ts"))) {
			// The attribute registry is the one shared module: a table of key names, with no code to carry.
			const relative = ModuleGraph.specifiers(readFileSync(file, "utf8")).filter(
				(name) => name.startsWith(".") && name !== "./internal/telemetry.js",
			);
			assert.deepStrictEqual(relative, [], file);
		}
	});
});
