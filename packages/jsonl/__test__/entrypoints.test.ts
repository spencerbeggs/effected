import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module and bare specifier reachable from an entrypoint, transitively. */
const reachableFrom = (entry: string): ReadonlySet<string> => {
	const { modules, packages } = ModuleGraph.walk(entry, { extension: ".ts" });
	return new Set([...modules, ...packages]);
};

describe("entrypoint boundary", () => {
	it("nothing reachable from `.` imports node:* or the Node watcher", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		const offenders = [...reachable].filter(
			(entry) => entry.startsWith("node:") || /src\/(NodeJournalWatcher|JournalFile|node)\.ts$/.test(entry),
		);
		assert.deepStrictEqual(offenders, [], "the platform backend belongs behind ./node");
	});

	it("positive control: ./node DOES reach node:fs and the Node watcher", () => {
		const reachable = reachableFrom(resolve(SRC, "node.ts"));
		assert.isTrue(reachable.has("node:fs"), "the walker must record bare specifiers");
		assert.isTrue([...reachable].some((entry) => /src\/NodeJournalWatcher\.ts$/.test(entry)));
	});

	it("the walker resolves the main entry's modules, or it proves nothing", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));
		assert.isTrue([...reachable].some((entry) => /src\/internal\/engine\.ts$/.test(entry)));
	});

	it("./node exports the Node watcher, the sync file reader and nothing else", async () => {
		const node = await import("../src/node.js");
		assert.deepStrictEqual(Object.keys(node).sort(), ["JournalCursor", "JournalFile", "NodeJournalWatcher"]);
	});
});
