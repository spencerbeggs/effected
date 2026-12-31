import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/**
 * Every module reachable from an entrypoint, with every bare specifier those modules name: static `from`, side-effect
 * `import "…"` and dynamic `import("…")` alike, type-only included, because a type-only import of an optional peer
 * still breaks type resolution for a consumer who skipped it.
 */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" });

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` names @effected/memfs or the testing modules", () => {
		const { modules: files, packages: bare } = reachableFrom(resolve(SRC, "index.ts"));
		const offenders = files.filter((file) => /src\/(AppTest|testing)\.ts$/.test(file));
		assert.deepStrictEqual(offenders, [], "test utilities belong behind ./testing");
		const peers = bare.filter(
			(specifier) => specifier === "@effected/memfs" || specifier.startsWith("@effected/memfs/"),
		);
		assert.deepStrictEqual(peers, [], "@effected/memfs is an optional peer the root must never reach");
		assert.isFalse(
			bare.includes("@effected/app/testing"),
			"a self-reference is a way into ./testing no relative edge shows",
		);
	});

	it("positive control: ./testing DOES reach AppTest and @effected/memfs", () => {
		const { modules: files, packages: bare } = reachableFrom(resolve(SRC, "testing.ts"));
		assert.isTrue(files.some((file) => /src\/AppTest\.ts$/.test(file)));
		assert.isTrue(bare.includes("@effected/memfs/MemoryFileSystem"));
	});

	it("the walker resolves the main entry's modules, or it proves nothing", () => {
		const { modules: files, packages: bare } = reachableFrom(resolve(SRC, "index.ts"));
		assert.isTrue(files.some((file) => /src\/AppStore\.ts$/.test(file)));
		assert.isTrue(bare.includes("@effected/store/Store"));
	});

	it("the main entry and ./testing export disjoint surfaces", async () => {
		const main = await import("../src/index.js");
		const testing = await import("../src/testing.js");
		assert.deepStrictEqual(Object.keys(main).sort(), ["App", "AppCache", "AppConfig", "AppStore"]);
		assert.deepStrictEqual(Object.keys(testing).sort(), ["AppTest"]);
		assert.notProperty(main.App, "layerTest");
	});
});
